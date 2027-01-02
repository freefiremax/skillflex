import { type MediaAsset, prisma } from '@skillflex/db'
import {
  RECORDING_COMPLETE_FRACTION,
  effectiveLiveClassStatus,
  liveClassJoinWindow,
  type Language,
  type LiveClassStatus,
} from '@skillflex/shared'
import { HttpError } from '../../lib/auth.js'
import { expired, playableUrl } from '../../lib/media.js'

type Transaction = Parameters<Parameters<typeof prisma.$transaction>[0]>[0]

export async function lockClass(tx: Transaction, id: string) {
  await tx.$queryRaw`SELECT id FROM public.live_classes WHERE id = ${id} FOR UPDATE`
}

// Serialize the first decision as well as revisions to an existing decision.
export async function lockAttendanceRegistration(
  tx: Transaction, registrationId: string, classId: string,
) {
  const [registration] = await tx.$queryRaw<Array<{ id: string; studentId: string }>>`
    SELECT id, "studentId" FROM public.live_class_registrations
    WHERE id = ${registrationId} AND "classId" = ${classId} FOR UPDATE
  `
  return registration
}

/**
 * The subset of a LiveClass every serializer here needs. Written as a structural
 * type rather than a Prisma payload type so these helpers can be called with a
 * `select`ed row as well as a full one.
 */
interface ClassRow {
  id: string
  mentorId: string
  orgId: string | null
  title: string
  description: string | null
  skill: string | null
  language: string
  status: string
  scheduledAt: Date
  durationMinutes: number
  capacity: number
  joinUrl: string | null
  startedAt: Date | null
  endedAt: Date | null
  recordingMediaId: string | null
  recordingPublishedAt: Date | null
}

interface MentorRow {
  id: string
  headline: string | null
  user: { name: string }
}

interface RegistrationRow {
  id: string
  registeredAt: Date
  attendedAt: Date | null
  watchedSeconds: number
  completedAt: Date | null
}

/**
 * Who a student is allowed to see. A lecture is open to everyone unless it was
 * scoped to a single college, which is the same argument as the mentor pool:
 * cross-institutional by default, private only when someone asks for it.
 */
export function visibilityFilter(orgIds: string[]) {
  return { OR: [{ orgId: null }, { orgId: { in: orgIds } }] }
}

/** Only an unambiguous student membership grants institution-scoped access. */
export async function orgIdsForUser(userId: string, db: Transaction = prisma): Promise<string[]> {
  const memberships = await db.orgMembership.findMany({
    where: { userId, role: 'student' },
    select: { orgId: true },
    take: 2,
  })
  return memberships.length === 1 ? [memberships[0]!.orgId] : []
}

/**
 * Whether the room is enterable right now.
 *
 * Two separate conditions, and both matter: the clock has to be inside the join
 * window, AND the mentor has to have actually started the class. A student let
 * into an empty room because the schedule said 11:00 concludes the product is
 * broken, not that the mentor is late.
 */
export function joinability(cls: ClassRow): {
  status: LiveClassStatus
  canJoin: boolean
  opensAt: Date
  closesAt: Date
  reason: string | null
} {
  const status = effectiveLiveClassStatus(cls)
  const { opensAt, closesAt } = liveClassJoinWindow(cls.scheduledAt, cls.durationMinutes)
  const now = Date.now()

  let reason: string | null = null
  if (status === 'cancelled') reason = 'This class was cancelled.'
  else if (status === 'ended') reason = 'This class has ended.'
  else if (now < opensAt.getTime()) reason = 'The room opens shortly before the start time.'
  else if (cls.status !== 'live') reason = 'Waiting for the mentor to start the class.'

  return { status, canJoin: reason === null, opensAt, closesAt, reason }
}

/**
 * A playable URL for a published recording.
 *
 * Same rule as curriculum's pickAsset() and submissions: ask playableUrl(),
 * never trust the stored column. For providers that sign it is null by design.
 */
async function recordingUrl(media: MediaAsset | null): Promise<string | null> {
  if (!media || media.kind !== 'lecture_recording' || media.deletedAt || media.status !== 'ready') return null
  try {
    return await playableUrl(media)
  } catch {
    return null
  }
}

/** Shape sent to students for a lecture in a list or on its own page. */
export async function serializeClass(
  cls: ClassRow & {
    mentor: MentorRow
    recordingMedia?: MediaAsset | null
    _count?: { registrations: number }
  },
  registration?: RegistrationRow | null,
) {
  const { status, canJoin, opensAt, closesAt, reason } = joinability(cls)
  const registered = Boolean(registration)
  const seatsTaken = cls._count?.registrations ?? 0

  /**
   * "A recording exists" and "we can play it" are two different questions, and
   * conflating them is what made an ended lecture claim nothing had been
   * published while sitting in the library. This is the first question, and it
   * is deliberately the same test the /recordings SQL filter and
   * serializeForMentor() use — those three disagreeing is the bug.
   */
  const media = cls.recordingMedia ?? null
  const hasRecording = Boolean(
    cls.recordingPublishedAt && media && !media.deletedAt && media.status === 'ready',
  )
  /** And this is the second: null here means the player shows "unavailable". */
  const recordingPlaybackUrl = hasRecording ? await recordingUrl(media) : null

  return {
    id: cls.id,
    title: cls.title,
    description: cls.description,
    skill: cls.skill,
    language: cls.language as Language,
    status,
    scheduledAt: cls.scheduledAt,
    durationMinutes: cls.durationMinutes,
    capacity: cls.capacity,
    seatsTaken,
    seatsLeft: Math.max(0, cls.capacity - seatsTaken),
    isFull: seatsTaken >= cls.capacity,
    mentor: {
      id: cls.mentor?.id ?? '',
      name: cls.mentor?.user?.name ?? 'Mentor',
      headline: cls.mentor?.headline ?? null,
    },
    joinOpensAt: opensAt,
    joinClosesAt: closesAt,
    canJoin: canJoin && registered,
    joinBlockedReason: registered ? reason : 'Register first to get the room link.',
    /** Never leaked before the room opens — see the /join route. */
    joinUrl: canJoin && registered ? cls.joinUrl : null,
    isInApp: !cls.joinUrl,
    isRegistered: registered,
    attendedAt: registration?.attendedAt ?? null,
    /** Both null until the mentor actually runs it — see effectiveLiveClassStatus. */
    startedAt: cls.startedAt,
    endedAt: cls.endedAt,
    hasRecording,
    recordingPublishedAt: cls.recordingPublishedAt,
    recordingPlaybackUrl,
    recordingDurationSeconds: cls.recordingMedia?.durationSeconds ?? null,
    watchedSeconds: registration?.watchedSeconds ?? 0,
    completedAt: registration?.completedAt ?? null,
  }
}

/** Mentor-facing shape: the roster, room link, and recording playback details. */
export async function serializeForMentor(
  cls: ClassRow & {
    recordingMedia?: MediaAsset | null
    _count?: { registrations: number }
  },
) {
  const seatsTaken = cls._count?.registrations ?? 0
  const media = cls.recordingMedia ?? null
  const hasRecording = Boolean(
    cls.recordingPublishedAt && media && !media.deletedAt && media.status === 'ready',
  )
  const recordingPlaybackUrl = hasRecording ? await recordingUrl(media) : null

  return {
    id: cls.id,
    title: cls.title,
    description: cls.description,
    skill: cls.skill,
    language: cls.language as Language,
    status: effectiveLiveClassStatus(cls),
    storedStatus: cls.status,
    scheduledAt: cls.scheduledAt,
    durationMinutes: cls.durationMinutes,
    capacity: cls.capacity,
    seatsTaken,
    joinUrl: cls.joinUrl,
    startedAt: cls.startedAt,
    endedAt: cls.endedAt,
    /** Same test as serializeClass() and the /recordings filter — keep them equal. */
    hasRecording,
    recordingPublishedAt: cls.recordingPublishedAt,
    recordingPlaybackUrl,
    recordingDurationSeconds: cls.recordingMedia?.durationSeconds ?? null,
  }
}

/** Load a class the mentor owns, or refuse. */
export async function ownedClass(classId: string, mentorId: string, db: Transaction = prisma) {
  const cls = await db.liveClass.findUnique({
    where: { id: classId },
    include: { recordingMedia: true, _count: { select: { registrations: true } } },
  })
  if (!cls) throw new HttpError(404, 'Class not found')
  if (cls.mentorId !== mentorId) throw new HttpError(403, 'That is not your class')
  return cls
}

/**
 * Register a student, guarding capacity and the class being still upcoming.
 *
 * Lock the class before checking remaining seats. A registration retry finds
 * the original row and succeeds even when the class has since filled up.
 */
export async function register(classId: string, studentId: string, orgIds: string[]) {
  return prisma.$transaction(async (tx) => {
    await lockClass(tx, classId)
    const cls = await tx.liveClass.findFirst({
      where: { id: classId, ...visibilityFilter(orgIds) },
      include: { _count: { select: { registrations: true } } },
    })
    if (!cls) throw new HttpError(404, 'Class not found')

    const existing = await tx.liveClassRegistration.findUnique({
      where: { classId_studentId: { classId, studentId } },
    })
    if (existing) return existing

    const status = effectiveLiveClassStatus(cls)
    if (status === 'cancelled') throw new HttpError(409, 'That class was cancelled', 'CLASS_CANCELLED')
    if (status === 'ended') {
      throw new HttpError(409, 'That class has already ended', 'CLASS_ENDED')
    }
    if (cls._count.registrations >= cls.capacity) {
      throw new HttpError(409, 'That class is full', 'CLASS_FULL')
    }

    return tx.liveClassRegistration.create({ data: { classId, studentId } })
  })
}

/**
 * Save watch progress on a recording.
 *
 * Monotonic: `watchedSeconds` only ever moves forward. Scrubbing back to
 * rewatch a bit must not undo a completion, and a stale in-flight request
 * arriving late must not either.
 */
export async function saveProgress(input: {
  classId: string
  studentId: string
  orgIds: string[]
  watchedSeconds: number
}) {
  const { classId, studentId, orgIds, watchedSeconds } = input

  return prisma.$transaction(async (tx) => {
    await lockClass(tx, classId)
    const cls = await tx.liveClass.findFirst({
      where: { id: classId, ...visibilityFilter(orgIds) },
      include: { recordingMedia: true },
    })
    if (!cls) throw new HttpError(404, 'Class not found')
    const media = cls.recordingMedia
    if (!cls.recordingPublishedAt || !media || media.kind !== 'lecture_recording' ||
      media.status !== 'ready' || expired(media)) {
      throw new HttpError(400, 'That class has no recording', 'NO_RECORDING')
    }

    const where = { classId_studentId: { classId, studentId } }
    const existing = await tx.liveClassRegistration.findUnique({ where })
    const furthest = Math.max(existing?.watchedSeconds ?? 0, watchedSeconds)
    const completed = existing?.completedAt ?? (media.durationSeconds &&
      furthest >= media.durationSeconds * RECORDING_COMPLETE_FRACTION ? new Date() : null)

    if (!existing) await tx.liveClassRegistration.create({ data: { classId, studentId } })
    return tx.liveClassRegistration.update({
      where,
      data: { watchedSeconds: furthest, completedAt: completed },
    })
  })
}
