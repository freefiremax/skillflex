import { createReadStream } from 'node:fs'
import { lstat } from 'node:fs/promises'
import path from 'node:path'
import type { FastifyInstance } from 'fastify'
import { prisma } from '@skillflex/db'
import { canReadMedia } from './access.js'
import { z } from 'zod'
import { MEDIA_KINDS, SUBMISSION_RETENTION_DAYS } from '@skillflex/shared'
import { badRequest, currentUser, forbidden, notFound, requireAuth } from '../../lib/auth.js'
import { expired, mediaProvider, playableUrl, validObject, validPlayback, validLocalPath } from '../../lib/media.js'

/**
 * A student practice clip is capped at two minutes; a recorded lecture is hours.
 * One bound has to cover both, so it is the generous one — this is a sanity
 * check against garbage, not the assignment's duration limit (which is enforced
 * per-assignment in the submissions module).
 */
const MAX_DURATION_SECONDS = 6 * 60 * 60

const createMediaSchema = z.object({
  kind: z.enum(MEDIA_KINDS).default('submission_video'),
  durationSeconds: z.number().int().min(1).max(MAX_DURATION_SECONDS).optional(),
  /**
   * What MediaRecorder produced. Providers that store to object storage need it
   * to pick a file extension at reserve time, before any bytes exist.
   */
  contentType: z.string().max(120).optional(),
}).strict()

const completeMediaSchema = z.object({
  sizeBytes: z.number().int().positive().max(2147483647).optional(),
  durationSeconds: z.number().int().min(1).max(MAX_DURATION_SECONDS).optional(),
}).strict()

/**
 * Media lifecycle: reserve -> upload -> mark ready.
 *
 * In production the browser never posts bytes here — it gets a signed ticket
 * and PUTs straight to the storage provider, then calls /:id/complete. The
 * direct upload route below exists only because the local dev provider has
 * nowhere else to put the file.
 *
 * Playback links are minted only after access checks and never persisted.
 */
export async function mediaRoutes(app: FastifyInstance) {
  /** Step 1: reserve a MediaAsset row and get somewhere to upload to. */
  app.post('/', { preHandler: requireAuth }, async (request, reply) => {
    const user = currentUser(request)
    const body = createMediaSchema.parse(request.body ?? {})

    const allowedRole = {
      submission_video: 'student', lecture_recording: 'mentor', lesson_video: 'platform_admin',
    }[body.kind]
    if (user.role !== allowedRole) throw forbidden()

    // DPDP: the retention deadline is set at creation, not "later, when we get
    // around to it". Student video is the sensitive asset in this product.
    const retentionUntil =
      body.kind === 'submission_video'
        ? new Date(Date.now() + SUBMISSION_RETENTION_DAYS * 24 * 60 * 60 * 1000)
        : null

    const media = await prisma.mediaAsset.create({
      data: {
        provider: mediaProvider.name,
        kind: body.kind,
        status: 'pending',
        ownerUserId: user.sub,
        durationSeconds: body.durationSeconds ?? null,
        retentionUntil,
      },
    })

    const ticket = await mediaProvider.createUploadTicket({
      mediaId: media.id,
      kind: body.kind,
      contentType: body.contentType,
    })
    await prisma.mediaAsset.update({
      where: { id: media.id },
      data: { externalId: ticket.externalId },
    })

    return reply.code(201).send({
      mediaId: media.id,
      uploadUrl: ticket.uploadUrl,
      headers: ticket.headers ?? {},
      provider: mediaProvider.name,
    })
  })

  /**
   * Step 2 (local dev only): accept the bytes.
   * Streamed to disk — the file is never buffered in memory.
   */
  app.post('/:id/upload', { preHandler: requireAuth }, async (request, reply) => {
    const user = currentUser(request)
    const { id } = request.params as { id: string }

    if (!mediaProvider.acceptDirectUpload) {
      throw badRequest(
        'This provider does not accept direct uploads — use the signed upload URL',
        'DIRECT_UPLOAD_UNSUPPORTED',
      )
    }

    const media = await prisma.mediaAsset.findUnique({ where: { id } })
    if (!media || expired(media) || media.ownerUserId !== user.sub || !validObject(media)) {
      throw notFound('Media not found')
    }
    if (media.status !== 'pending') throw badRequest('Upload unavailable')

    const file = await request.file()
    if (!file) throw badRequest('No file in request', 'NO_FILE')

    const claim = await prisma.mediaAsset.updateMany({
      where: { id, status: 'pending', deletedAt: null }, data: { status: 'uploading' },
    })
    if (!claim.count) throw badRequest('Upload unavailable')

    try {
      const stored = await mediaProvider.acceptDirectUpload({
        mediaId: id,
        filename: file.filename ?? 'recording.webm',
        stream: file.file,
      })

      const updated = await prisma.mediaAsset.update({
        where: { id, status: 'uploading', deletedAt: null },
        data: {
          status: 'ready',
          externalId: stored.externalId,
          localPath: stored.localPath ?? null,
          playbackUrl: null,
          sizeBytes: stored.sizeBytes ?? null,
        },
      })

      return reply.send({
        ok: true,
        mediaId: updated.id,
        status: updated.status,
        playbackUrl: await playableUrl(updated),
      })
    } catch (err) {
      await prisma.mediaAsset.updateMany({ where: { id, status: 'uploading' }, data: { status: 'failed' } })
      throw err
    }
  })

  /**
   * Step 3 (signed-upload providers): the client tells us the bytes landed.
   *
   * Verify the reserved object exists before accepting completion.
   */
  app.post('/:id/complete', { preHandler: requireAuth }, async (request, reply) => {
    const user = currentUser(request)
    const { id } = request.params as { id: string }
    const body = completeMediaSchema.parse(request.body ?? {})

    const media = await prisma.mediaAsset.findUnique({ where: { id } })
    if (!media || expired(media) || media.ownerUserId !== user.sub || !validObject(media)) {
      throw notFound('Media not found')
    }
    if (!media.externalId || !mediaProvider.checkUpload || media.status !== 'pending') {
      throw badRequest('Upload unavailable')
    }
    await mediaProvider.checkUpload(media.externalId)
    const updated = await prisma.mediaAsset.update({
      where: { id, status: 'pending', deletedAt: null },
      data: {
        status: 'ready',
        playbackUrl: null,
        ...(body.sizeBytes ? { sizeBytes: body.sizeBytes } : {}),
        ...(body.durationSeconds ? { durationSeconds: body.durationSeconds } : {}),
      },
    })

    return reply.send({
      ok: true,
      mediaId: updated.id,
      status: updated.status,
      playbackUrl: await playableUrl(updated),
    })
  })

  /** Poll target for the client while an upload settles. */
  app.get('/:id', { preHandler: requireAuth }, async (request) => {
    const { id } = request.params as { id: string }
    const media = await prisma.mediaAsset.findUnique({ where: { id } })
    if (!media || !(await canReadMedia(currentUser(request), media))) throw notFound('Media not found')

    return {
      id: media.id,
      status: media.status,
      kind: media.kind,
      playbackUrl: await playableUrl(media),
      durationSeconds: media.durationSeconds,
      retentionUntil: media.retentionUntil,
    }
  })

  // HTML video elements cannot set an Authorization header. Local development
  // uses a short-lived capability bound to one asset, just like cloud playback.
  if (mediaProvider.name === 'local') {
    app.get('/:id/stream', async (request, reply) => {
      const { id } = request.params as { id: string }
      const { expires, sig } = request.query as { expires?: string; sig?: string }
      if (typeof sig !== 'string' || !validPlayback(id, Number(expires), sig)) throw notFound()
      const row = await prisma.mediaAsset.findUnique({ where: { id } })
      if (!row?.localPath || !validLocalPath(row) || expired(row) || row.status !== 'ready') throw notFound()
      const ext = path.extname(row.localPath)
      const info = await lstat(row.localPath).catch(() => null)
      if (!info?.isFile() || !info.size) throw notFound()
      reply.header('Accept-Ranges', 'bytes').header('X-Content-Type-Options', 'nosniff')
        .header('Content-Security-Policy', "default-src 'none'; sandbox")
        .type(ext === '.mp4' ? 'video/mp4' : 'video/webm')
      const range = request.headers.range
      if (!range) return reply.header('Content-Length', info.size).send(createReadStream(row.localPath))
      const match = /^bytes=(\d*)-(\d*)$/.exec(range)
      const start = match?.[1] ? Number(match[1]) : Math.max(0, info.size - Number(match?.[2]))
      const end = match?.[1] && match[2] ? Math.min(Number(match[2]), info.size - 1) : info.size - 1
      if (!match || (!match[1] && !match[2]) || start > end) {
        return reply.code(416).header('Content-Range', `bytes */${info.size}`).send()
      }
      return reply.code(206).header('Content-Range', `bytes ${start}-${end}/${info.size}`)
        .header('Content-Length', end - start + 1).send(createReadStream(row.localPath, { start, end }))
    })
  }
}
