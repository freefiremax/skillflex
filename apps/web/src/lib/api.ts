/**
 * Tiny fetch wrapper. Everything goes through /api (Vite proxies it in dev,
 * same-origin in prod). The JWT lives in localStorage — fine for this product's
 * threat model; a refresh-token dance is deferred until there's a reason.
 */

const TOKEN_KEY = 'skillflex.token'

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}
export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

export interface ApiError {
  message: string
  code?: string
  fields?: Array<{ path: string; message: string }>
}

export class ApiRequestError extends Error {
  constructor(
    public status: number,
    public body: ApiError,
  ) {
    super(body.message)
  }
}

/**
 * Fired when the server rejects our token, so the auth provider can drop `me`
 * and fall back to the login screen.
 *
 * Clearing localStorage alone is not enough: a tab that was already open keeps
 * its authenticated shell rendered and quietly sends anonymous requests, so
 * every panel fills with "Not signed in" until the user reloads by hand.
 */
type UnauthorizedListener = () => void
let unauthorizedListener: UnauthorizedListener | undefined

export function onUnauthorized(listener: UnauthorizedListener | undefined) {
  unauthorizedListener = listener
}

function describeNonJsonFailure(res: Response): ApiError {
  return {
    message: res.status === 401 ? 'Please sign in again.' : 'The service could not complete your request. Try again.',
    code: 'NON_JSON_RESPONSE',
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {}
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`

  let payload: BodyInit | undefined
  if (body instanceof FormData) {
    payload = body
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }

  let res: Response
  try {
    res = await fetch(`/api${path}`, { method, headers, body: payload,
      ...(path.startsWith('/live/classes/') && path.endsWith('/peer') ? { signal: AbortSignal.timeout(10_000) } : {}),
      ...(path === '/auth/logout' ? { keepalive: true, signal: AbortSignal.timeout(8000) } : {}), })
  } catch {
    // fetch only rejects on a transport failure — DNS, offline, CORS preflight.
    // Distinguish it from an HTTP error so the user is not told to check a
    // password when the phone simply lost signal.
    throw new ApiRequestError(0, {
      message: 'Could not reach the server. Check your connection and try again.',
      code: 'NETWORK_ERROR',
    })
  }

  if (res.status === 204) return undefined as T

  // Read as text first: a body can only be consumed once, and we need the raw
  // string to report anything useful when it is not JSON.
  const raw = await res.text()
  let data: { error?: ApiError } | undefined
  if (raw) {
    try {
      data = JSON.parse(raw)
    } catch {
      data = undefined
    }
  }

  if (!res.ok) {
    const trusted = res.headers.get('X-SkillFlex-Error') === '1' &&
      data?.error && typeof data.error.message === 'string' &&
      res.status < 500
    const err: ApiError = trusted && data?.error ? data.error :
      res.status === 503 ? { code: 'SERVICE_UNAVAILABLE', message: 'The service is temporarily unavailable. Try again shortly.' } :
        describeNonJsonFailure(res)
    // A dead/expired token: drop it so the app falls back to the login screen.
    if (res.status === 401 && token === getToken()) {
      setToken(null)
      unauthorizedListener?.()
    }
    throw new ApiRequestError(res.status, err)
  }

  if (!raw) return undefined as T
  if (data === undefined) {
    // A 200 that isn't JSON means index.html came back in place of the API —
    // returning it as T would fail later, somewhere far less obvious.
    throw new ApiRequestError(res.status, describeNonJsonFailure(res))
  }
  return data as T
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),

  /** Raw upload for the local media provider (multipart, own progress). */
  async upload(path: string, file: Blob, filename: string): Promise<{ mediaId: string; playbackUrl: string }> {
    const form = new FormData()
    form.append('file', file, filename)
    return request('POST', path, form)
  },
}
