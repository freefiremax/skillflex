import { unlink } from 'node:fs/promises'
import { prisma } from '@skillflex/db'
import type { FastifyBaseLogger } from 'fastify'
import { mediaProvider, validLocalPath, validObject } from '../lib/media.js'

/**
 * Retention purge.
 *
 * Every submission video gets a retentionUntil at creation; this job hard-
 * deletes the bytes once that date passes and marks the row deleted. The row
 * survives so feedback history and accreditation aggregates stay intact — it is
 * the video that goes, which is the part that's actually sensitive.
 *
 * Invoked by the Node timer, the authenticated Vercel retention route,
 * or the Cloudflare scheduled handler.
 */
export async function purgeExpiredMedia(log: FastifyBaseLogger): Promise<number> {
  const due = await prisma.mediaAsset.findMany({
    where: {
      provider: mediaProvider.name,
      deletedAt: null,
      retentionUntil: { not: null, lte: new Date() },
    },
    orderBy: { retentionUntil: 'asc' },
    take: 200,
  })

  let purged = 0
  for (const asset of due) {
    try {
      if (asset.provider === 'local') {
        if (asset.localPath) {
          if (!validLocalPath(asset)) throw new Error('Invalid local object')
          await unlink(asset.localPath).catch((err: NodeJS.ErrnoException) => {
            if (err.code !== 'ENOENT') throw err
          })
        } else if (asset.status !== 'pending') {
          throw new Error('Missing local object path')
        }
      } else {
        if (!validObject(asset) || !asset.externalId || !mediaProvider.deleteObject) {
          throw new Error('Invalid storage object')
        }
        await mediaProvider.deleteObject(asset.externalId)
      }

      await prisma.mediaAsset.update({
        where: { id: asset.id },
        data: { deletedAt: new Date(), status: 'deleted', localPath: null, playbackUrl: null },
      })
      purged += 1
    } catch {
      log.error({ mediaId: asset.id }, 'retention purge failed for asset')
    }
  }

  if (purged > 0) log.info({ purged }, 'retention purge complete')
  return purged
}

const ONE_HOUR = 60 * 60 * 1000

export function startRetentionJob(log: FastifyBaseLogger): NodeJS.Timeout {
  // Run once shortly after boot, then hourly.
  setTimeout(() => {
    void purgeExpiredMedia(log).catch(() => log.error('retention job crashed'))
  }, 10_000)

  const timer = setInterval(() => {
    void purgeExpiredMedia(log).catch(() => log.error('retention job crashed'))
  }, ONE_HOUR)

  timer.unref()
  return timer
}
