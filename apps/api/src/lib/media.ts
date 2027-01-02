import { createHmac, timingSafeEqual } from 'node:crypto'
import type { MediaAsset } from '@skillflex/db'
import { createWriteStream } from 'node:fs'
import { mkdir, unlink } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Readable } from 'node:stream'
import { AwsClient } from 'aws4fetch'
import { HttpError } from './auth.js'
import { env } from './env.js'

function getDirname(): string {
  try {
    if (typeof import.meta.url === 'string' && import.meta.url) {
      return path.dirname(fileURLToPath(import.meta.url))
    }
  } catch {}
  return process.cwd?.() ?? ''
}

const here = getDirname()
export const storageRoot = path.resolve(here, '../../', process.env.STORAGE_DIR || 'storage')

export interface UploadTicket {
  /** Where the browser should PUT/POST the bytes. */
  uploadUrl: string
  /** Provider-side id we persist on MediaAsset.externalId. */
  externalId: string
  /** Extra headers/fields the client must send. */
  headers?: Record<string, string>
}

export interface StoredObject {
  externalId: string
  localPath?: string
  sizeBytes?: number
}

/**
 * Video never streams through the API in production. The browser uploads
 * straight to the provider and calls authenticated completion.
 * Proxying video through Node is the fastest
 * way to melt a small server and a bandwidth budget at once.
 *
 * The local provider below is a dev stand-in that writes to ./storage so the
 * stack runs with no third-party account. It is the ONLY implementation that
 * accepts bytes through the API, and it is not for production use.
 */
export interface MediaProvider {
  readonly name: string
  createUploadTicket(input: {
    mediaId: string
    kind: string
    /** Lets the provider pick a file extension for the stored object. */
    contentType?: string
  }): Promise<UploadTicket>
  /** Only the local dev provider implements this. */
  acceptDirectUpload?(input: {
    mediaId: string
    filename: string
    stream: Readable
  }): Promise<StoredObject>
  signedPlaybackUrl(externalId: string, expiresInSeconds: number): Promise<string>
  checkUpload?(externalId: string): Promise<void>
  /** Hard-delete the bytes. Used by the retention job. */
  deleteObject?(externalId: string): Promise<void>
}

function localSignature(id: string, expires: number) {
  return createHmac('sha256', env.JWT_SECRET).update(`local-playback:${id}:${expires}`).digest('base64url')
}

export function validPlayback(id: string, expires: number, signature: string) {
  if (!Number.isSafeInteger(expires) || expires <= Date.now()) return false
  const expected = Buffer.from(localSignature(id, expires))
  const actual = Buffer.from(signature)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

class LocalMediaProvider implements MediaProvider {
  readonly name = 'local'

  async createUploadTicket({ mediaId }: { mediaId: string; kind: string }): Promise<UploadTicket> {
    return {
      uploadUrl: `/api/media/${mediaId}/upload`,
      externalId: mediaId,
    }
  }

  async acceptDirectUpload({
    mediaId,
    filename,
    stream,
  }: {
    mediaId: string
    filename: string
    stream: Readable
  }): Promise<StoredObject> {
    const safeExt = path.extname(filename).toLowerCase() === '.mp4' ? '.mp4' : '.webm'
    const dir = path.join(storageRoot, 'submissions')
    await mkdir(dir, { recursive: true })
    const filePath = path.join(dir, `${mediaId}${safeExt}`)
    const file = createWriteStream(filePath, { flags: 'wx', mode: 0o600 })
    let created = false
    file.once('open', () => { created = true })
    try {
      await pipeline(stream, file)
      if (!file.bytesWritten) throw new HttpError(400, 'Empty upload')
      if ((stream as Readable & { truncated?: boolean }).truncated) {
        throw new HttpError(400, 'Upload too large')
      }
    } catch (error) {
      if (created) await unlink(filePath)
      throw error
    }
    return {
      externalId: mediaId,
      localPath: filePath,
      sizeBytes: file.bytesWritten,
    }
  }

  async signedPlaybackUrl(id: string, ttl: number) {
    const expires = Date.now() + ttl * 1000
    return `/api/media/${id}/stream?expires=${expires}&sig=${localSignature(id, expires)}`
  }
}

/** video/webm;codecs=vp9 -> webm. Whatever MediaRecorder picked, we store it as-is. */
function extensionFor(contentType: string | undefined): string {
  if (contentType?.includes('mp4')) return 'mp4'
  return 'webm'
}

/**
 * Object key inside the bucket, also persisted as externalId. Keyed by media
 * kind rather than a fixed prefix — lesson video and student video want
 * separating, and the key must not change after the ticket is handed out.
 */
function objectPathFor(mediaId: string, kind: string, contentType?: string): string {
  const folder = kind.replace(/[^a-z0-9_-]/gi, '') || 'other'
  return `${folder}/${mediaId}.${extensionFor(contentType)}`
}

/**
 * Supabase Storage, private bucket.
 *
 * Deliberately no @supabase/supabase-js: all three operations we need are one
 * HTTP call each, and Node 20+ has global fetch. Adding the SDK to save ~40
 * lines would mean a dependency install and a bigger serverless bundle.
 *
 * Note there is no acceptDirectUpload — bytes go browser -> Supabase and never
 * touch the API, which is also what keeps us under Vercel's 4.5 MB body cap.
 */
class SupabaseMediaProvider implements MediaProvider {
  readonly name = 'supabase'

  private get base(): string {
    return `${(env.SUPABASE_URL || '').replace(/\/+$/, '')}/storage/v1`
  }
  private get bucket(): string {
    return env.SUPABASE_STORAGE_BUCKET || 'submissions'
  }
  private get key(): string {
    return env.SUPABASE_SERVICE_ROLE_KEY || ''
  }

  private async call<T>(method: string, urlPath: string, body?: unknown): Promise<T> {
    let res: Response
    try {
      res = await fetch(`${this.base}${urlPath}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.key}`,
          apikey: this.key,
          'Content-Type': 'application/json',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    } catch {
      throw new HttpError(502, 'Video storage unavailable', 'STORAGE_UNREACHABLE')
    }

    if (!res.ok) throw new HttpError(502, 'Video storage request failed', 'STORAGE_ERROR')
    return (await res.json()) as T
  }

  async createUploadTicket({
    mediaId,
    kind,
    contentType,
  }: {
    mediaId: string
    kind: string
    contentType?: string
  }): Promise<UploadTicket> {
    const objectPath = objectPathFor(mediaId, kind, contentType)

    await this.requirePrivateBucket()
    const url = await this.signUpload(objectPath)

    return {
      uploadUrl: `${this.base}${url}`,
      externalId: objectPath,
      headers: { 'content-type': contentType ?? 'video/webm' },
    }
  }

  private async requirePrivateBucket() {
    const bucket = await this.call<{ public: boolean }>('GET', `/bucket/${this.bucket}`)
    if (bucket.public !== false) throw new HttpError(503, 'Private video storage required')
  }

  /** Response url is relative and already carries ?token=<jwt>. */
  private async signUpload(objectPath: string): Promise<string> {
    const { url } = await this.call<{ url: string }>(
      'POST',
      `/object/upload/sign/${this.bucket}/${objectPath}`,
      {},
    )
    return url
  }

  async checkUpload(key: string) {
    await this.requirePrivateBucket()
    await this.call('GET', `/object/info/${this.bucket}/${key}`)
  }

  async signedPlaybackUrl(externalId: string, expiresInSeconds: number): Promise<string> {
    await this.requirePrivateBucket()
    const { signedURL } = await this.call<{ signedURL: string }>(
      'POST',
      `/object/sign/${this.bucket}/${externalId}`,
      { expiresIn: expiresInSeconds },
    )
    return `${this.base}${signedURL}`
  }

  async deleteObject(externalId: string): Promise<void> {
    await this.call('DELETE', `/object/${this.bucket}`, { prefixes: [externalId] })
  }

}

/**
 * Cloudflare R2, private bucket, reached over its S3-compatible API.
 *
 * Deliberately the presigning path rather than the Worker `MEDIA_BUCKET`
 * binding. The binding only exists inside Workers, so the same code would have
 * to be rewritten when the API runs on Vercel; worse, a bound upload has to be
 * piped through the Worker itself, which buffers the whole video under a 128 MB
 * memory cap and has no way to hand out a presigned GET. SigV4 gives us the
 * browser-to-bucket path and time-limited playback on both hosts.
 *
 * aws4fetch over @aws-sdk/client-s3: it is ~2 KB against a multi-megabyte SDK,
 * signs through crypto.subtle (so it runs unmodified in Workers and Node 20),
 * and all we need is three signed requests.
 */
class R2MediaProvider implements MediaProvider {
  readonly name = 'r2'

  /** SigV4 presigning is capped at seven days by the protocol; R2 enforces it. */
  readonly maxPlaybackTtlSeconds = 7 * 24 * 60 * 60

  private _client?: AwsClient

  private get client(): AwsClient {
    if (!this._client) {
      this._client = new AwsClient({
        accessKeyId: env.R2_ACCESS_KEY_ID || '',
        secretAccessKey: env.R2_SECRET_ACCESS_KEY || '',
        service: 's3',
        region: 'auto',
      })
    }
    return this._client
  }

  private get endpoint(): string {
    return `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
  }

  private get bucket(): string {
    return env.R2_BUCKET || 'pymedia'
  }

  async checkUpload(key: string) {
    const response = await this.client.fetch(`${this.endpoint}/${this.bucket}/${key}`, { method: 'HEAD' })
    if (!response.ok) throw new HttpError(502, 'Unable to confirm video upload')
  }

  /**
   * Sign a URL into the query string, with the expiry set *before* signing.
   *
   * aws4fetch only supplies X-Amz-Expires when the caller left it out (it
   * defaults to 86400) and never clamps, so a longer value would be signed and
   * then rejected by R2 with a 403 — a signature that is structurally correct
   * and still fails. Each caller passes a value it has already bounded.
   */
  private async presign(
    method: 'GET' | 'PUT',
    key: string,
    expiresInSeconds: number,
  ): Promise<string> {
    const url = new URL(`${this.endpoint}/${this.bucket}/${key}`)
    url.searchParams.set('X-Amz-Expires', String(Math.max(1, Math.floor(expiresInSeconds))))
    const { url: signed } = await this.client.sign(new Request(url, { method }), {
      aws: { signQuery: true },
    })
    return signed.toString()
  }

  async createUploadTicket({
    mediaId,
    kind,
    contentType,
  }: {
    mediaId: string
    kind: string
    contentType?: string
  }): Promise<UploadTicket> {
    const key = objectPathFor(mediaId, kind, contentType)
    return {
      uploadUrl: await this.presign('PUT', key, R2_UPLOAD_TTL_SECONDS),
      externalId: key,
      // content-type is explicitly excluded from the SigV4 signature by
      // aws4fetch, so the browser can send whatever MediaRecorder produced.
      headers: { 'content-type': contentType ?? 'video/webm' },
    }
  }

  async signedPlaybackUrl(externalId: string, expiresInSeconds: number): Promise<string> {
    const ttl = Math.min(expiresInSeconds, this.maxPlaybackTtlSeconds)
    return this.presign('GET', externalId, ttl)
  }

  /**
   * A real DELETE, not the retention job's opinion of one. R2 answers 204 for a
   * key that already does not exist, which is the outcome the caller wanted.
   */
  async deleteObject(externalId: string): Promise<void> {
    let res: Response
    try {
      res = await this.client.fetch(`${this.endpoint}/${this.bucket}/${externalId}`, {
        method: 'DELETE',
      })
    } catch (cause) {
      throw new HttpError(
        502,
        `Video storage is unreachable at R2 — ${(cause as Error).message}`,
        'STORAGE_UNREACHABLE',
      )
    }
    if (!res.ok && res.status !== 404) {
      throw new HttpError(
        502,
        `R2 refused to delete ${externalId} (${res.status}). Check that R2_ACCESS_KEY_ID has Object Read & Write on "${this.bucket}".`,
        'STORAGE_MISCONFIGURED',
      )
    }
  }

}

const R2_UPLOAD_TTL_SECONDS = 60 * 60

// Never use a stored URL or sign a key belonging to another row or provider.
export function validObject(media: MediaAsset) {
  if (!/^[a-zA-Z0-9_-]+$/.test(media.id) || media.provider !== mediaProvider.name) return false
  return media.provider === 'local'
    ? media.externalId === media.id
    : ['webm', 'mp4'].some((ext) => media.externalId === objectPathFor(media.id, media.kind, ext))
}

export function validLocalPath(media: MediaAsset) {
  return media.provider === 'local' && validObject(media) && ['.webm', '.mp4'].some(
    (ext) => media.localPath === path.join(storageRoot, 'submissions', media.id + ext),
  )
}

export function expired(media: MediaAsset) {
  return !!media.deletedAt || !!(media.retentionUntil && media.retentionUntil.getTime() <= Date.now())
}

export function playbackTtl(media: MediaAsset): number {
  if (expired(media) || media.status !== 'ready' || !media.externalId || !validObject(media)) return 0
  if (media.provider === 'local' && !validLocalPath(media)) return 0
  const limit = media.kind === 'submission_video' ? 300 : 3600
  return media.retentionUntil
    ? Math.min(limit, Math.floor((media.retentionUntil.getTime() - Date.now()) / 1000))
    : limit
}

export async function playableUrl(media: MediaAsset): Promise<string | null> {
  const ttl = playbackTtl(media)
  return ttl > 0 && media.externalId ? mediaProvider.signedPlaybackUrl(media.externalId, ttl) : null
}

function build(): MediaProvider {
  switch (env.MEDIA_PROVIDER) {
    case 'local':
      return new LocalMediaProvider()
    case 'supabase':
      return new SupabaseMediaProvider()
    case 'r2':
    case 'cloudflare':
      return new R2MediaProvider()
    default:
      return new LocalMediaProvider()
  }
}

let instance: MediaProvider | undefined

function getMediaProvider(): MediaProvider {
  if (!instance) {
    instance = build()
  }
  return instance
}

export const mediaProvider: MediaProvider = new Proxy({} as MediaProvider, {
  get(_target, prop: string | symbol) {
    const p = getMediaProvider()
    const val = (p as any)[prop]
    return typeof val === 'function' ? val.bind(p) : val
  },
})
