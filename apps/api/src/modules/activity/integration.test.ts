import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@skillflex/db'
import { buildApp } from '../../app.js'
import {
  finalizeActivitySessionById,
  openOrResumeActivitySession,
  submitActivityCheckpoints,
} from './service.js'
import { DEFAULT_ACTIVITY_TIMING } from './timing.js'

const SHOULD_RUN = Boolean(process.env.TEST_DATABASE_URL)

describe('activity & attendance PostgreSQL integration', { skip: !SHOULD_RUN }, () => {
  const tag = `test_${randomUUID().slice(0, 8)}`
  let app: Awaited<ReturnType<typeof buildApp>>

  let prisma: PrismaClient
  let orgAId = ''
  let orgBId = ''
  let cohortAId = ''
  let studentAUserId = ''
  let studentAId = ''
  let studentBUserId = ''
  let studentBId = ''
  let mentorUserId = ''
  let mentorId = ''
  let otherMentorUserId = ''
  let otherMentorId = ''
  let adminAUserId = ''
  let adminBUserId = ''
  let trackId = ''
  let moduleId = ''
  let lessonId = ''
  let classId = ''
  let registrationId = ''

  const password = randomUUID()
  async function login(email: string) {
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } })
    assert.equal(res.statusCode, 200)
    return res.json().token as string
  }

  before(async () => {
    const passwordHash = await bcrypt.hash(password, 10)
    assert.equal(process.env.NODE_ENV, 'test')
    assert.equal(process.env.DATABASE_URL, process.env.TEST_DATABASE_URL,
      'Point both database URLs at the same isolated database before starting the test process')
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.TEST_DATABASE_URL!).hostname))
    const fixture = new URL(process.env.TEST_DATABASE_URL!)
    if (process.env.SF_LOCAL_FIXTURES === '1') {
      assert.match(fixture.href, /^postgresql:\/\/sf9@localhost:55409\/phase_tests\?host=\/tmp\/sf9\.[a-zA-Z0-9]+$/)
      fixture.username = 'postgres'
    }
    prisma = new PrismaClient({ datasourceUrl: fixture.href })
    app = await buildApp()

    const orgA = await prisma.organization.create({
      data: { name: `Org A ${tag}`, slug: `org-a-${tag}` },
    })
    const orgB = await prisma.organization.create({
      data: { name: `Org B ${tag}`, slug: `org-b-${tag}` },
    })
    orgAId = orgA.id
    orgBId = orgB.id

    const cohortA = await prisma.cohort.create({
      data: { orgId: orgAId, name: `Cohort A ${tag}`, year: 2026 },
    })
    cohortAId = cohortA.id

    const sAUser = await prisma.user.create({
      data: {
        email: `student-a-${tag}@example.com`,
        passwordHash,
        name: 'Student A',
        role: 'student',
      },
    })
    studentAUserId = sAUser.id
    await prisma.orgMembership.create({
      data: { orgId: orgAId, userId: studentAUserId, role: 'student' },
    })
    const sA = await prisma.studentProfile.create({
      data: { userId: studentAUserId, cohortId: cohortAId, preferredLanguages: ['en'] },
    })
    studentAId = sA.id

    const sBUser = await prisma.user.create({
      data: {
        email: `student-b-${tag}@example.com`,
        passwordHash,
        name: 'Student B',
        role: 'student',
      },
    })
    studentBUserId = sBUser.id
    await prisma.orgMembership.create({
      data: { orgId: orgBId, userId: studentBUserId, role: 'student' },
    })
    const sB = await prisma.studentProfile.create({
      data: { userId: studentBUserId, preferredLanguages: ['en'] },
    })
    studentBId = sB.id

    const mUser = await prisma.user.create({
      data: {
        email: `mentor-${tag}@example.com`,
        passwordHash,
        name: 'Mentor One',
        role: 'mentor',
      },
    })
    mentorUserId = mUser.id
    const [, m] = await prisma.$transaction([
      prisma.$executeRaw`SET LOCAL skillflex.decision = 'identity_verified'`,
      prisma.mentorProfile.create({
        data: { userId: mentorUserId, isVerified: true, languages: ['en'], skills: ['self_introduction'] },
      }),
    ])
    mentorId = m.id

    const m2User = await prisma.user.create({
      data: {
        email: `mentor2-${tag}@example.com`,
        passwordHash,
        name: 'Mentor Two',
        role: 'mentor',
      },
    })
    otherMentorUserId = m2User.id
    const [, m2] = await prisma.$transaction([
      prisma.$executeRaw`SET LOCAL skillflex.decision = 'identity_verified'`,
      prisma.mentorProfile.create({
        data: { userId: otherMentorUserId, isVerified: true, languages: ['en'], skills: ['self_introduction'] },
      }),
    ])
    otherMentorId = m2.id

    const admA = await prisma.user.create({
      data: {
        email: `admin-a-${tag}@example.com`,
        passwordHash,
        name: 'Admin A',
        role: 'college_admin',
      },
    })
    adminAUserId = admA.id
    await prisma.orgMembership.create({
      data: { orgId: orgAId, userId: adminAUserId, role: 'college_admin' },
    })

    const admB = await prisma.user.create({
      data: {
        email: `admin-b-${tag}@example.com`,
        passwordHash,
        name: 'Admin B',
        role: 'college_admin',
      },
    })
    adminBUserId = admB.id
    await prisma.orgMembership.create({
      data: { orgId: orgBId, userId: adminBUserId, role: 'college_admin' },
    })

    const track = await prisma.track.create({
      data: { slug: `track-${tag}`, title: `Track ${tag}`, isPublished: true },
    })
    trackId = track.id
    const mod = await prisma.module.create({
      data: { trackId, title: `Module ${tag}` },
    })
    moduleId = mod.id
    const lesson = await prisma.lesson.create({
      data: { moduleId, title: `Lesson ${tag}`, durationSeconds: 1200 },
    })
    lessonId = lesson.id

    const cls = await prisma.liveClass.create({
      data: {
        mentorId,
        orgId: orgAId,
        title: `Live ${tag}`,
        language: 'en',
        status: 'live',
        scheduledAt: new Date(),
        startedAt: new Date(),
        joinUrl: 'https://meet.example.com/room',
      },
    })
    classId = cls.id

    const reg = await prisma.liveClassRegistration.create({
      data: { classId, studentId: studentAId },
    })
    registrationId = reg.id
  })

  after(async () => {
    if (!app) return
    await prisma.track.deleteMany({ where: { id: trackId } })
    await prisma.organization.deleteMany({ where: { id: { in: [orgAId, orgBId] } } })
    await prisma.user.deleteMany({
      where: {
        id: {
          in: [
            studentAUserId,
            studentBUserId,
            mentorUserId,
            otherMentorUserId,
            adminAUserId,
            adminBUserId,
          ],
        },
      },
    })
    await prisma.$disconnect()
    await app.close()
  })

  it('rejects session creation when feature flag is off by default', async () => {
    const token = await login(`student-a-${tag}@example.com`)
    const res = await app.inject({
      method: 'POST',
      url: '/api/activity/sessions',
      headers: { authorization: `Bearer ${token}` },
      payload: { lessonId },
    })
    assert.equal(res.statusCode, 403)
  })

  it('deduplicates concurrent start requests, duplicate checkpoints, and finalization races', async () => {
    const startClock = () => new Date('2026-12-03T10:00:00.000Z')
    const deps = { clock: startClock, trackingEnabled: true, timing: DEFAULT_ACTIVITY_TIMING }

    const [s1, s2] = await Promise.all([
      openOrResumeActivitySession(studentAUserId, studentAId, { lessonId }, deps),
      openOrResumeActivitySession(studentAUserId, studentAId, { lessonId }, deps),
    ])
    assert.equal(s1.sessionId, s2.sessionId)
    assert.equal(s1.phaseSeconds, s2.phaseSeconds)

    const sampleTime = new Date(
      new Date(s1.anchorAt).getTime() + s1.phaseSeconds * 1000 + 1000,
    )
    const submitDeps = { clock: () => sampleTime, trackingEnabled: true, timing: DEFAULT_ACTIVITY_TIMING }

    const [r1, r2, r3] = await Promise.all([
      submitActivityCheckpoints(
        studentAId,
        s1.sessionId,
        {
          version: 1,
          samples: [
            {
              slot: 0,
              sampledAt: sampleTime.toISOString(),
              signal: 'activity',
              evidence: 'player_progress',
            },
          ],
        },
        submitDeps,
      ),
      submitActivityCheckpoints(
        studentAId,
        s1.sessionId,
        {
          version: 1,
          samples: [
            {
              slot: 0,
              sampledAt: sampleTime.toISOString(),
              signal: 'activity',
              evidence: 'player_progress',
            },
          ],
        },
        submitDeps,
      ),
      submitActivityCheckpoints(
        studentAId,
        s1.sessionId,
        {
          version: 1,
          samples: [
            {
              slot: 0,
              sampledAt: sampleTime.toISOString(),
              signal: 'connected_only',
            },
          ],
        },
        submitDeps,
      ),
    ])

    const allResults = [r1.results[0]!.result, r2.results[0]!.result, r3.results[0]!.result]
    assert.equal(allResults.filter((x) => x === 'accepted').length, 1)
    assert.equal(allResults.filter((x) => x === 'duplicate').length, 2)

    const endClock = () => new Date('2026-12-03T10:10:00.000Z')
    const finalized = await finalizeActivitySessionById(s1.sessionId, {
      clock: endClock,
      timing: DEFAULT_ACTIVITY_TIMING,
    })
    assert.ok(finalized)
    // The connected-only request may win the race. Only an activity signal counts as observed.
    assert.equal(finalized.summary.observedCount, r3.results[0]!.result === 'accepted' ? 0 : 1)
    assert.equal(finalized.summary.deliveredCount, 1)
  })

  it('preserves external join attendedAt and isolates orgs and mentor ownership', async () => {
    const studentAToken = await login(`student-a-${tag}@example.com`)
    const joinRes = await app.inject({
      method: 'POST',
      url: `/api/live/classes/${classId}/join`,
      headers: { authorization: `Bearer ${studentAToken}` },
    })
    assert.equal(joinRes.statusCode, 200)

    const mentorToken = await login(`mentor-${tag}@example.com`)
    const otherMentorToken = await login(`mentor2-${tag}@example.com`)

    // Other mentor cannot access unowned class attendance
    const forbiddenMentorRes = await app.inject({
      method: 'GET',
      url: `/api/live/mentor/classes/${classId}/attendance`,
      headers: { authorization: `Bearer ${otherMentorToken}` },
    })
    assert.equal(forbiddenMentorRes.statusCode, 403)

    // Owning mentor sees Meeting link opened & Pending review
    const rosterRes = await app.inject({
      method: 'GET',
      url: `/api/live/mentor/classes/${classId}/attendance`,
      headers: { authorization: `Bearer ${mentorToken}` },
    })
    assert.equal(rosterRes.statusCode, 200)
    const rosterBody = rosterRes.json()
    assert.equal(rosterBody.rows[0].decisionState, 'pending_review')
    assert.ok(rosterBody.rows[0].meetingLinkOpenedAt)

    // Optimistic revision update & stale revision conflict
    const patchOk = await app.inject({
      method: 'PATCH',
      url: `/api/live/mentor/classes/${classId}/attendance/${registrationId}`,
      headers: { authorization: `Bearer ${mentorToken}` },
      payload: {
        state: 'present',
        reasonCode: 'verified_externally',
        expectedRevision: 1,
        idempotencyKey: `idem-${tag}-1`,
      },
    })
    assert.equal(patchOk.statusCode, 200)
    assert.equal(patchOk.json().decision.revision, 2)

    const patchStale = await app.inject({
      method: 'PATCH',
      url: `/api/live/mentor/classes/${classId}/attendance/${registrationId}`,
      headers: { authorization: `Bearer ${mentorToken}` },
      payload: {
        state: 'absent',
        reasonCode: 'no_evidence',
        expectedRevision: 1,
        idempotencyKey: `idem-${tag}-2`,
      },
    })
    assert.equal(patchStale.statusCode, 409)

    // Org B admin cannot see Org A's registrations/decisions
    const adminBToken = await login(`admin-b-${tag}@example.com`)
    const orgBReport = await app.inject({
      method: 'GET',
      url: '/api/orgs/attendance-report',
      headers: { authorization: `Bearer ${adminBToken}` },
    })
    assert.equal(orgBReport.statusCode, 200)
    assert.equal(orgBReport.json().liveClasses.registrations, 0)
  })
})
