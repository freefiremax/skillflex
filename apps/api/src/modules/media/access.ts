import { prisma, type MediaAsset } from '@skillflex/db'
import type { AuthUser } from '../../lib/auth.js'
import { expired, playableUrl } from '../../lib/media.js'

// requireAuth has checked the live role, active account and mentor approval.
// Published lessons and lectures have separate audience checks in their modules.
export async function canReadMedia(user: AuthUser, media: MediaAsset) {
  if (expired(media) || !media.ownerUserId) return false
  if (user.sub === media.ownerUserId) return true
  if (media.kind !== 'submission_video' || user.role !== 'mentor' || !user.mentorId) return false
  const submission = await prisma.submission.findFirst({
    where: {
      mediaId: media.id,
      status: { in: ['submitted', 'in_review', 'reviewed'] },
      student: {
        userId: media.ownerUserId,
        mentorAssignments: { some: { mentorId: user.mentorId, endedAt: null } },
      },
    },
    select: { id: true },
  })
  return Boolean(submission)
}

export async function submissionPlayback(user: AuthUser, media: MediaAsset | null) {
  if (media?.kind !== 'submission_video' || !(await canReadMedia(user, media))) return null
  return playableUrl(media)
}
