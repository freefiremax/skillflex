import { isConnectFailure } from '@skillflex/db'
import { HttpError } from './auth.js'

const configurationErrors = new Set(['P1000', 'P1003', 'P1012'])
const transientErrors = new Set(['P1001', 'P1002', 'P1008', 'P1017', 'P2024'])

export function asDatabaseError(err: unknown): HttpError | undefined {
  if (!err || typeof err !== 'object') return undefined
  const error = err as { name?: unknown; code?: unknown; errorCode?: unknown }
  const code = typeof error.code === 'string' ? error.code : error.errorCode
  if (typeof code === 'string' && configurationErrors.has(code)) {
    return new HttpError(500, 'Database unavailable', 'DB_MISCONFIGURED')
  }
  if ((typeof code === 'string' && transientErrors.has(code)) ||
      error.name === 'PrismaClientUnknownRequestError' || isConnectFailure(err)) {
    return new HttpError(503, 'Database unavailable', 'DB_UNAVAILABLE')
  }
  return undefined
}
