import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import bcrypt from 'bcryptjs'
import { STANDARD_SEAT_PRICE, formatSeatPrice, registerSchema } from '@skillflex/shared'

const tag = randomUUID()
const password = randomUUID()
const email = (name) => name + '-' + tag + '@example.test'
const student = {
  name: 'Test Student', email: email('student'), password, orgSlug: tag,
  role: 'student', consentVideoRecording: true,
}

it('rejects unexpected roles, privileged properties and invalid enrollment fields', () => {
  assert.equal(registerSchema.safeParse(student).success, true)
  for (const input of [
    { role: 'platform_admin' }, { role: 'college_admin' }, { role: 'invalid' },
    { isVerified: true }, { isActive: true }, { orgId: tag }, { mentorId: tag },
    { orgSlug: '' }, { orgSlug: '../' }, { role: 'mentor' }, { email: 'bad' },
    { password: 'short' }, { password: '😀'.repeat(20) },
  ]) assert.equal(registerSchema.safeParse({ ...student, ...input }).success, false)
})

describe('security with Fastify and disposable PostgreSQL', { skip: !process.env.TEST_DATABASE_URL }, () => {
  let auditStart
  let app, prisma, storage, org, otherOrg, admin, platform, owner, other, pending, mentor, next
  let mentorId, nextId, pendingId, studentId, assignmentId, mediaId, trackId, lessonId
  const headers = (token) => token ? { authorization: 'Bearer ' + token } : {}
  async function call(method, url, code, token, payload, extra = {}) {
    const res = await app.inject({ method, url: '/api' + url, headers: headers(token), payload, ...extra })
    assert.equal(res.statusCode, code, method + ' ' + url + ' returned ' + res.statusCode)
    return res.json()
  }
  const login = async (name, status = 200) =>
    (await call('POST', '/auth/login', status, null, { email: email(name), password })).token
  const get = (url, code, token) => call('GET', url, code, token)
  const register = (body, code) => call('POST', '/auth/register', code, null, body)
  const createMentor = async (name) => {
    const body = { name, email: email(name), password, role: 'mentor' }
    assert.deepEqual(await register(body, 202), { pending: true })
    return prisma.mentorProfile.findFirstOrThrow({ where: { user: { email: body.email } } })
  }
  const upload = (id, token, status) => call('POST', '/media/' + id + '/upload', status, token,
    Buffer.from('--test\r\nContent-Disposition: form-data; name="file"; filename="clip.webm"\r\nContent-Type: video/webm\r\n\r\nabcdef\r\n--test--\r\n'),
    { headers: { ...headers(token), 'content-type': 'multipart/form-data; boundary=test' } })

  before(async () => {
    assert.equal(process.env.NODE_ENV, 'test')
    assert.equal(process.env.DATABASE_URL, process.env.TEST_DATABASE_URL)
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.TEST_DATABASE_URL).hostname))
    storage = await mkdtemp(join(tmpdir(), 'skillflex-test-'))
    Object.assign(process.env, {
      ACTIVITY_TRACKING_ENABLED: 'true', STORAGE_DIR: storage, MEDIA_PROVIDER: 'local', JWT_SECRET: randomUUID(),
      AUTH_REGISTER_PER_IP: '20', AUTH_LOGIN_PER_IP: '50', AUTH_LOGIN_FAILURES: '3',
      AUTH_LOGIN_WINDOW_SECONDS: '3', AUTH_REGISTER_WINDOW_SECONDS: '3600', AUTH_GLOBAL_PER_MINUTE: '600',
    })
    const { PrismaClient } = await import('@skillflex/db')
    const fixture = new URL(process.env.TEST_DATABASE_URL)
    if (process.env.SF_LOCAL_FIXTURES === '1') {
      assert.match(fixture.href, /^postgresql:\/\/sf9@localhost:55409\/phase_tests\?host=\/tmp\/sf9\.[a-zA-Z0-9]+$/)
      fixture.username = 'postgres'
    }
    prisma = new PrismaClient({ datasourceUrl: fixture.href })
    ;[{ start: auditStart }] = await prisma.$queryRaw`SELECT clock_timestamp() AS start`
    const { buildApp } = await import('../apps/api/src/app.ts')
    app = await buildApp()
    const passwordHash = await bcrypt.hash(password, 10)
    for (const role of ['college_admin', 'platform_admin']) {
      await prisma.user.create({ data: { name: role, email: email(role), role, passwordHash } })
    }
    platform = await login('platform_admin')
    org = await call('POST', '/orgs', 201, platform, { name: 'Test Campus', slug: tag })
    otherOrg = await call('POST', '/orgs', 201, platform, { name: 'Other Campus', slug: tag + '-b' })
    admin = await login('college_admin')
    await get('/orgs/subscription', 403, admin)
    await prisma.orgMembership.create({ data: {
      user: { connect: { email: email('college_admin') } }, role: 'college_admin', org: { connect: { id: org.id } },
    } })
    await get('/auth/me', 401, admin)
    admin = await login('college_admin')
    const track = await prisma.track.create({ data: { slug: tag, title: 'Testing', isPublished: true } })
    trackId = track.id
    const module = await prisma.module.create({ data: { title: 'Test', trackId } })
    const lesson = await prisma.lesson.create({ data: { moduleId: module.id, title: 'Lesson' } })
    lessonId = lesson.id
    assignmentId = (await prisma.assignment.create({ data: {
      lessonId: lesson.id, title: 'Test', brief: 'Practice', rubric: [{ key: 'voice', max: 5, label: 'Voice' }],
    } })).id
  })

  after(async () => {
    await app?.close()
    if (prisma) {
      const users = await prisma.user.findMany({ where: { email: { endsWith: '-' + tag + '@example.test' } } })
      if (trackId) await prisma.track.deleteMany({ where: { id: trackId } })
      await prisma.mediaAsset.deleteMany({ where: { ownerUserId: { in: users.map(u => u.id) } } })
      await prisma.user.deleteMany({ where: { id: { in: users.map(u => u.id) } } })
      await prisma.organization.deleteMany({ where: { slug: { in: [tag, tag + '-b'] } } })
      await prisma.$disconnect()
    }
    if (storage) await rm(storage, { recursive: true, force: true })
  })

  it('denies public admins and mass assignment while preserving scoped admin access', async () => {
    for (const input of [{ role: 'college_admin' }, { role: 'platform_admin' }, { role: 'owner' },
      { isVerified: true }, { orgId: otherOrg.id }, { consentVideoRecording: false }]) {
      await register({ ...student, ...input }, 400)
    }
    await register({ ...student, orgSlug: tag + '-missing' }, 404)
    assert.equal((await get('/orgs/subscription', 200, admin)).org.id, org.id)
    await call('POST', '/orgs', 403, admin, { name: 'Wrong', slug: 'wrong' })
  })

  it('applies the standard semester price to new seats and preserves separate historical amounts', async () => {
    const subscription = () => get('/orgs/subscription', 200, admin)
    const initial = await subscription()
    assert.deepEqual(STANDARD_SEAT_PRICE, { amountPaise: 400000, currency: 'INR', unit: 'student', period: 'semester' })
    assert.deepEqual(initial.standardPrice, STANDARD_SEAT_PRICE)
    assert.equal(initial.recordedPricePerSeatPaise, STANDARD_SEAT_PRICE.amountPaise)
    assert.equal(initial.status, 'trial')
    assert.equal(formatSeatPrice(initial.standardPrice), '₹4,000 per student per semester')
    const historical = await prisma.subscription.create({
      data: { orgId: org.id, seats: 2, status: 'cancelled', pricePerSeat: 50000, startsAt: new Date(Date.now() + 60000) },
    })
    try {
      for (const pricePerSeat of [50000, null]) {
        await prisma.subscription.update({ where: { id: historical.id }, data: { pricePerSeat } })
        const info = await subscription()
        assert.deepEqual(info.standardPrice, STANDARD_SEAT_PRICE)
        assert.equal(info.recordedPricePerSeatPaise, pricePerSeat)
      }
    } finally {
      await prisma.subscription.delete({ where: { id: historical.id } })
    }
  })

  it('requires approval for login, assignment, protected routes and discovery', async () => {
    const applicant = await createMentor('pending')
    pendingId = applicant.id
    assert.equal(applicant.isVerified, false)
    await login('pending', 403)
    pending = app.jwt.sign({ sub: applicant.userId, role: 'mentor', mentorId: pendingId, email: email('pending') })
    for (const path of ['/mentorship/students', '/submissions/queue', '/auth/me']) await get(path, 401, pending)
    await call('PATCH', '/mentorship/profile', 401, pending, { isVerified: true })
    const approved = await createMentor('mentor')
    mentorId = approved.id
    await prisma.$transaction([
      prisma.$executeRaw`SET LOCAL skillflex.decision = 'identity_verified'`,
      prisma.mentorProfile.update({ where: { id: mentorId }, data: { isVerified: true } }),
    ])
    mentor = await login('mentor')
    await call('PATCH', '/mentorship/profile', 400, mentor, { role: 'platform_admin' })
    await call('PATCH', '/mentorship/profile', 400, mentor, { isVerified: true })
    await call('PATCH', '/mentorship/profile', 200, mentor, { headline: 'Test' })
    const result = await register(student, 201)
    owner = result.token
    const me = await get('/auth/me', 200, owner)
    studentId = me.student.id
    assert.equal(me.org.id, org.id)
    assert.equal((await get('/mentorship/me', 200, owner)).mentor.id, mentorId)
    assert.ok(!(await get('/mentorship/mentors', 200, owner)).mentors.some(m => m.id === pendingId))
    await get('/mentorship/mentors/' + pendingId, 404, owner)
    assert.equal((await get('/mentorship/mentors/' + mentorId, 200, owner)).id, mentorId)
    await call('POST', '/mentorship/switch', 404, owner, { toMentorId: pendingId, reasonCode: 'other' })
    await register({ ...student, email: student.email.toUpperCase() }, 409)
    assert.ok(await login('student'))
    other = (await register({ ...student, email: email('other'), orgSlug: otherOrg.slug }, 201)).token
    assert.equal((await get('/orgs/students', 200, admin)).students.length, 1)
    assert.equal((await get('/mentorship/me', 200, other)).mentor.id, mentorId)
    const second = await createMentor('second')
    nextId = second.id
    await prisma.$transaction([
      prisma.$executeRaw`SET LOCAL skillflex.decision = 'identity_verified'`,
      prisma.mentorProfile.update({ where: { id: nextId }, data: { isVerified: true } }),
    ])
    next = await login('second')
  })

  it('keeps institution codes usable for signup and provisions each trial exactly once', async () => {
    await call('POST', '/orgs', 400, platform, { name: 'Too long', slug: 'a'.repeat(121) })
    const slug = tag + '-trial'
    const create = () => app.inject({
      method: 'POST', url: '/api/orgs', headers: headers(platform), payload: { name: 'Trial', slug, seats: 2 },
    })
    try {
      assert.deepEqual((await Promise.all([create(), create()])).map(r => r.statusCode).sort(), [201, 409])
      const trial = await prisma.organization.findUniqueOrThrow({ where: { slug } })
      assert.equal(await prisma.subscription.count({ where: { orgId: trial.id, seats: 2, status: 'trial' } }), 1)
    } finally { await prisma.organization.deleteMany({ where: { slug } }) }
  })

  it('isolates two colleges, ignores foreign selectors and revokes stale administrator access', async () => {
    const b = await prisma.user.create({ data: {
      email: email('admin-b'), name: 'Admin B', passwordHash: await bcrypt.hash(password, 10), role: 'college_admin',
    } })
    const membership = await prisma.orgMembership.create({ data: {
      userId: b.id, orgId: otherOrg.id, role: 'college_admin',
    } })
    const token = await login('admin-b')
    const studentB = (await get('/auth/me', 200, other)).student.id
    const board = await get('/progress/leaderboard', 200, owner)
    assert.equal(board.scopedTo, 'Test Campus')
    assert.deepEqual(board.peers.map(p => p.studentId), [studentId])
    for (const [actor, scope, member, foreign] of [[admin, org, studentId, otherOrg], [token, otherOrg, studentB, org]]) {
      const query = '?orgId=' + foreign.id
      const seats = await get('/orgs/subscription' + query, 200, actor)
      assert.deepEqual([seats.org.id, seats.seatsUsed], [scope.id, 1])
      assert.deepEqual((await get('/orgs/students' + query, 200, actor)).students.map(s => s.studentId), [member])
      assert.equal((await get('/orgs/report' + query, 200, actor)).cohortSize, 1)
      await get('/mentorship/health', 403, actor)
      await call('PATCH', '/mentorship/profile', 403, actor, { isVerified: true })
    }
    for (const actor of [platform, mentor, owner]) {
      for (const path of ['/orgs/report', '/orgs/students', '/orgs/subscription']) await get(path, 403, actor)
      await call('POST', '/orgs/cohorts', 403, actor, { name: 'Wrong', year: 2026 })
    }
    const cohort = await call('POST', '/orgs/cohorts', 201, token, { name: 'B only', year: 2026, orgId: org.id })
    assert.equal((await prisma.cohort.findUniqueOrThrow({ where: cohort })).orgId, otherOrg.id)
    await call('POST', '/orgs/cohorts', 409, token, { name: 'B only', year: 2026 })
    const userB = (await get('/auth/me', 200, other)).id
    const extra = await prisma.orgMembership.create({ data: { userId: userB, orgId: org.id, role: 'student' } })
    try {
      await get('/progress/leaderboard', 401, other)
      const ambiguous = await login('other')
      assert.deepEqual((await get('/progress/leaderboard', 200, ambiguous)).peers, [])
      assert.deepEqual((await get('/orgs/students', 200, admin)).students.map(s => s.studentId), [studentId])
      assert.equal((await get('/orgs/report', 200, token)).cohortSize, 0)
    } finally {
      await prisma.orgMembership.delete({ where: { id: extra.id } })
    }
    await prisma.orgMembership.delete({ where: { id: membership.id } })
    await get('/orgs/report', 401, token)
    await get('/orgs/report', 403, await login('admin-b'))
    try {
      const local = await prisma.cohort.create({ data: { orgId: org.id, name: 'A only', year: 2026 } })
      await prisma.studentProfile.update({ where: { id: studentB }, data: { cohortId: local.id } })
      const replacement = await prisma.orgMembership.create({ data: { userId: b.id, orgId: otherOrg.id, role: 'college_admin' } })
      const restored = await login('admin-b')
      assert.equal((await get('/orgs/students', 200, restored)).students[0].cohort, null)
      const changed = await login('other')
      assert.equal((await get('/auth/me', 200, changed)).student.cohort, null)
      const boardB = await get('/progress/leaderboard', 200, changed)
      assert.equal(boardB.scopedTo, 'Other Campus')
      assert.deepEqual(boardB.peers.map(p => p.studentId), [studentB])
      assert.equal((await get('/mentorship/students', 200, mentor)).students.find(s => s.studentId === studentB).cohort, null)
      await prisma.studentProfile.update({ where: { id: studentB }, data: { cohortId: cohort.id } })
      const valid = await login('other')
      assert.equal((await get('/auth/me', 200, valid)).student.cohort, 'B only')
      assert.equal((await get('/orgs/students', 200, restored)).students[0].cohort, 'B only')
      await prisma.orgMembership.delete({ where: { id: replacement.id } })
      const audit = await prisma.$queryRaw`SELECT kind FROM sf_audit.events WHERE target_id=${b.id} AND institution_id=${otherOrg.id}`
      for (const kind of ['membership_added', 'membership_removed']) assert.ok(audit.some(row => row.kind === kind))
    } finally {
      await prisma.studentProfile.update({ where: { id: studentB }, data: { cohortId: null } })
      other = await login('other')
    }
  })

  it('distinguishes unverified applicants from verified mentors in platform oversight', async () => {
    const { mentors } = await get('/mentorship/health', 200, platform)
    assert.equal(mentors.find(m => m.mentorId === pendingId).accessStatus, 'unverified')
    assert.equal(mentors.find(m => m.mentorId === mentorId).accessStatus, 'verified')
    assert.equal(mentors.find(m => m.mentorId === mentorId).metrics.activeStudents, 2)
    await call('PATCH', '/mentorship/profile', 403, platform, { isVerified: true })
    await login('pending', 403)
  })

  it('enrolls a racing student signup once with one college, consent and active mentor', async () => {
    const address = email('enroll')
    const enroll = orgSlug => app.inject({
      method: 'POST', url: '/api/auth/register', remoteAddress: '192.0.2.242',
      payload: { ...student, email: address, orgSlug },
    })
    try {
      const responses = await Promise.all([enroll(org.slug), enroll(otherOrg.slug)])
      assert.deepEqual(responses.map(r => r.statusCode).sort(), [201, 409])
      const index = responses.findIndex(r => r.statusCode === 201)
      const profile = await get('/auth/me', 200, responses[index].json().token)
      assert.equal(profile.org.id, [org.id, otherOrg.id][index])
      assert.equal(await prisma.orgMembership.count({ where: { userId: profile.id } }), 1)
      assert.equal(await prisma.consentRecord.count({ where: { userId: profile.id, granted: true } }), 1)
      assert.equal(await prisma.mentorAssignment.count({ where: { studentId: profile.student.id, endedAt: null } }), 1)
    } finally {
      await prisma.user.deleteMany({ where: { email: address } })
    }
  })

  it('authenticates live peers and rejects empty recordings', async () =>
    (await import('./live-peer.mjs')).verifyPeer({
      call, prisma, mentor, next, owner, other, admin, mentorId, studentId, org, app, headers,
    }))

  it('opens switching exactly seven elapsed days after a choice', async () => {
    const { switchWindow } = await import('../apps/api/src/modules/mentorship/service.ts')
    const last = new Date('2026-03-07T14:03:02.123Z')
    const at = new Date(last.getTime() + 7 * 86400_000)
    assert.equal(switchWindow(null, last).canSwitch, true)
    const before = switchWindow(last, new Date(at.getTime() - 1))
    assert.equal(before.canSwitch, false)
    assert.deepEqual(before.nextSwitchAt, at)
    assert.deepEqual(switchWindow(last, at), { canSwitch: true, nextSwitchAt: null, serverTime: at })
  })

  it('serializes competing initial allocations, manual switches and profile capacity changes', async () => {
    const { assignInitialMentor, switchMentor } = await import('../apps/api/src/modules/mentorship/service.ts')
    const fresh = (name) => prisma.studentProfile.create({ data: {
      preferredLanguages: [], user: { create: { email: email(name), role: 'student', name, passwordHash: randomUUID() } },
    } })
    const students = await Promise.all(['race1','race2','race3','race4','race5','race6'].map(fresh))
    const ids = students.map(s => s.id)
    const profile = (token, maxActiveStudents, code = 200) =>
      call('PATCH', '/mentorship/profile', code, token, { maxActiveStudents })
    const roster = mentorId => prisma.mentorAssignment.count({ where: { mentorId, endedAt: null } })
    const choose = (studentId, toMentorId) => switchMentor({ studentId, toMentorId, reasonCode: 'other' })
    const original = await prisma.mentorProfile.findMany({ where: { id: { in: [mentorId, nextId] } } })
    try {
      await profile(mentor, 1, 409)
      await profile(mentor, 2)
      await profile(next, 1)
      const initial = await Promise.all(students.slice(0, 2).map(s => assignInitialMentor(s.userId)))
      assert.equal(initial.filter(Boolean).length, 1)
      assert.equal(await roster(nextId), 1)
      const winner = initial.find(Boolean).studentId
      const loser = ids.slice(0, 2).find(id => id !== winner)
      await profile(mentor, 3)
      const race = await Promise.allSettled([choose(winner, mentorId), choose(loser, mentorId)])
      assert.equal(race.filter(r => r.status === 'fulfilled').length, 1)
      assert.equal(race.find(r => r.status === 'rejected').reason.code, 'MENTOR_FULL')
      assert.equal(await roster(mentorId), 3)
      assert.equal(await prisma.mentorAssignment.count({ where: { studentId: winner, endedAt: null } }), 1)
      await profile(mentor, 4)
      await profile(next, 2)
      const same = await Promise.allSettled([choose(ids[2], mentorId), choose(ids[2], nextId)])
      assert.equal(same.filter(r => r.status === 'fulfilled').length, 1)
      assert.equal(same.find(r => r.status === 'rejected').reason.code, 'SWITCH_COOLDOWN')
      assert.equal(await prisma.mentorSwitchEvent.count({ where: { studentId: ids[2] } }), 1)
      assert.equal(await prisma.mentorAssignment.count({ where: { studentId: ids[2], endedAt: null } }), 1)
      await profile(mentor, 5)
      await Promise.all([assignInitialMentor(students[3].userId), assignInitialMentor(students[3].userId)])
      assert.equal(await prisma.mentorSwitchEvent.count({ where: { studentId: ids[3] } }), 1)
      assert.equal(await prisma.mentorAssignment.count({ where: { studentId: ids[3], endedAt: null } }), 1)

      // Automatic matching and a voluntary switch share the same final seat.
      await call('PATCH', '/mentorship/profile', 200, next, { isAcceptingStudents: false })
      const limit = await roster(mentorId) + 1
      await profile(mentor, limit)
      const [automatic, manual] = await Promise.allSettled([
        assignInitialMentor(students[4].userId), choose(ids[5], mentorId),
      ])
      assert.equal(automatic.status, 'fulfilled')
      if (automatic.value) {
        assert.equal(manual.status, 'rejected')
        assert.equal(manual.reason.code, 'MENTOR_FULL')
      } else assert.equal(manual.status, 'fulfilled')
      assert.equal(await roster(mentorId), limit)
      assert.equal(await prisma.mentorSwitchEvent.count({ where: { studentId: { in: ids.slice(4) } } }), 1)
    } finally {
      await prisma.user.deleteMany({ where: { id: { in: students.map(s => s.userId) } } })
      for (const m of original) await prisma.mentorProfile.update({
        where: { id: m.id }, data: { maxActiveStudents: m.maxActiveStudents, isAcceptingStudents: m.isAcceptingStudents },
      })
    }
  })

  it('revalidates stale choices, rejects unauthorized switches and rolls back failed history writes', async () => {
    const payload = { toMentorId: nextId, reasonCode: 'other' }
    const attempt = (token, code) => call('POST', '/mentorship/switch', code, token, payload)
    const current = await get('/mentorship/me', 200, owner)
    assert.equal(current.canSwitch, true)
    assert.equal(current.nextSwitchAt, null)
    const history = await get('/mentorship/history', 200, owner)
    await attempt(null, 401)
    await attempt(mentor, 403)
    await attempt(admin, 403)
    const accepting = isAcceptingStudents => call('PATCH', '/mentorship/profile', 200, next, { isAcceptingStudents })
    await accepting(false)
    assert.ok(!(await get('/mentorship/mentors', 200, owner)).mentors.some(m => m.id === nextId))
    await attempt(owner, 409)
    await accepting(true)
    await prisma.$executeRaw`ALTER TABLE mentor_switch_events ADD CONSTRAINT test_history_failure CHECK ("reasonCode" <> 'other') NOT VALID`
    try {
      await attempt(owner, 503)
    } finally {
      await prisma.$executeRaw`ALTER TABLE mentor_switch_events DROP CONSTRAINT test_history_failure`
    }
    assert.deepEqual((await get('/mentorship/me', 200, owner)).mentor, current.mentor)
    assert.deepEqual(await get('/mentorship/history', 200, owner), history)
    assert.equal(await prisma.mentorAssignment.count({ where: { studentId } }), 1)
  })

  it('resolves only eligible lesson videos and reports matching language and duration on both reads', async () => {
    const video = async (language, durationSeconds) => {
      const { mediaId } = await call('POST', '/media', 201, platform, { kind: 'lesson_video', durationSeconds })
      await upload(mediaId, platform, 200)
      await prisma.lessonAsset.create({ data: { lessonId, language, mediaId } })
      return mediaId
    }
    const check = async (requested, expected, duration, available, id) => {
      const query = '?language=' + requested
      const detail = await get('/curriculum/lessons/' + lessonId + query, 200, owner)
      const { tracks } = await get('/curriculum/tracks' + query, 200, owner)
      const list = tracks.flatMap(t => t.modules.flatMap(m => m.lessons)).find(l => l.id === lessonId)
      for (const lesson of [list, detail]) {
        assert.deepEqual(lesson.availableLanguages, available)
        assert.equal(lesson.playbackLanguage, expected)
        assert.equal(lesson.playbackDurationSeconds, duration)
        if (id) assert.ok(lesson.playbackUrl?.startsWith('/api/media/' + id + '/stream?'))
        else assert.equal(lesson.playbackUrl, null)
      }
    }
    await prisma.lesson.update({ where: { id: lessonId }, data: { durationSeconds: 300 } })
    try {
      await prisma.lessonAsset.create({ data: { lessonId, language: 'mr' } })
      await check('mr', null, null, [])
      const en = await video('en')
      await check('mr', 'en', null, ['en'], en)
      const hi = await video('hi', 83)
      await check('mr', 'hi', 83, ['en', 'hi'], hi)
      await check('en', 'en', null, ['en', 'hi'], en)
      await prisma.lessonAsset.deleteMany({ where: { lessonId, language: 'mr' } })
      const mr = await video('mr', 17)
      await check('mr', 'mr', 17, ['en', 'hi', 'mr'], mr)
      const change = (id, data) => prisma.mediaAsset.update({ where: { id }, data })
      await change(hi, { status: 'pending' })
      await check('hi', 'en', null, ['en', 'mr'], en)
      await change(en, { retentionUntil: new Date(0) })
      await check('en', null, null, ['mr'])
      await change(mr, { kind: 'submission_video' })
      await check('mr', null, null, [])
    } finally {
      await prisma.lessonAsset.deleteMany({ where: { lessonId } })
      await prisma.lesson.update({ where: { id: lessonId }, data: { durationSeconds: null } })
    }
  })

  it('reads the student workspace and rejects student access to administrative records', async () => {
    for (const path of ['/curriculum/tracks', '/curriculum/lessons/' + lessonId,
      '/curriculum/assignments/' + assignmentId, '/curriculum/my-week', '/plans/current', '/plans/history',
      '/mentorship/history', '/consent', '/consent/export', '/activity/me', '/progress/me',
      '/progress/leaderboard', '/practice/summary', '/battles/summary', '/support/history',
      '/live/classes', '/live/next', '/live/my-classes', '/live/recordings']) await get(path, 200, owner)
    await call('POST', '/consent', 201, owner, { scope: 'video_recording', granted: true })
    await get('/orgs/report', 403, owner)
    await get('/mentorship/health', 403, owner)
    await get('/mentorship/students', 200, mentor)
    await get('/mentorship/health/me', 200, mentor)
    await get('/live/mentor/classes', 200, mentor)
  })

  it('allows scoped reporting and authorized platform operations', async () => {
    await get('/orgs/report', 200, admin)
    await get('/orgs/attendance-report', 200, admin)
    const outside = await prisma.cohort.create({ data: { orgId: otherOrg.id, name: 'Other', year: 2026 } })
    await get('/orgs/attendance-report?cohortId=' + outside.id, 403, admin)
    const denied = await prisma.$queryRaw`SELECT institution_id FROM sf_audit.events
      WHERE kind='cross_institution_denied' AND target_id=${outside.id}`
    assert.equal(denied[0]?.institution_id, otherOrg.id)
    await call('POST', '/orgs/cohorts', 201, admin, { name: 'Synthetic', year: 2026 })
    await get('/mentorship/health', 200, platform)
    await call('POST', '/curriculum/tracks', 403, admin, { title: 'Forbidden', slug: tag })
    const track = await call('POST', '/curriculum/tracks', 201, platform, { title: 'Extra', slug: tag + '-extra' })
    await prisma.track.delete({ where: { id: track.id } })
    await call('POST', '/curriculum/assignments', 201, platform, {
      lessonId, title: 'Practice', brief: 'Introduce yourself', rubric: [{ key: 'voice', label: 'Voice', max: 5 }],
    })
  })

  it('records effort, support and a mentor-led class with scoped controls', async () => {
    await call('POST', '/practice/attempts', 201, owner, { word: 'test', matched: true })
    await call('POST', '/battles/attempts', 201, owner, { mode: 'quiz', score: 1, total: 2 })
    await call('POST', '/support/chat', 201, owner, { message: 'Where is my feedback?' })
    const cls = await call('POST', '/live/classes', 201, mentor, {
      title: 'Synthetic class', scheduledAt: new Date(Date.now() + 60000).toISOString(),
    })
    const path = '/live/classes/' + cls.id
    await call('PATCH', path, 200, mentor, { title: 'Updated class' })
    await call('POST', path + '/register', 200, owner)
    await call('DELETE', path + '/register', 200, owner)
    await call('POST', path + '/register', 200, owner)
    await call('POST', path + '/start', 200, mentor)
    await call('POST', path + '/end', 200, mentor)
  })

  it('allocates the last live seat once and keeps start, join and end timestamps stable on retries', async () => {
    const joinUrl = 'https://meeting.example.test/live'
    const { id } = await call('POST', '/live/classes', 201, mentor, {
      title: 'One seat', scheduledAt: new Date().toISOString(), capacity: 1, joinUrl,
    })
    const path = '/live/classes/' + id
    const post = (suffix, status, token) => call('POST', path + suffix, status, token)
    const read = () => prisma.liveClass.findUniqueOrThrow({ where: { id } })
    const seats = () => prisma.liveClassRegistration.findMany({ where: { classId: id } })
    const actors = [owner, other]
    const registration = await Promise.all(actors.map(token => app.inject({
      method: 'POST', url: '/api' + path + '/register', headers: headers(token),
    })))
    assert.deepEqual(registration.map(r => r.statusCode).sort(), [200, 409])
    assert.equal((await seats()).length, 1)
    const winnerIndex = registration.findIndex(r => r.statusCode === 200)
    const winner = actors[winnerIndex]
    const loser = actors[1 - winnerIndex]
    await post('/register', 200, winner)
    await post('/join', 409, winner)
    await post('/start', 403, next)
    await post('/start', 200, mentor)
    const { startedAt } = await read()
    await post('/start', 200, mentor)
    assert.deepEqual((await read()).startedAt, startedAt)
    await post('/join', 403, loser)
    assert.equal((await post('/join', 200, winner)).joinUrl, joinUrl)
    const { attendedAt } = (await seats())[0]
    assert.ok(attendedAt)
    await post('/join', 200, winner)
    assert.deepEqual((await seats())[0].attendedAt, attendedAt)
    await call('POST', '/activity/sessions', 409, winner, { classId: id })
    await Promise.all([post('/end', 200, mentor), post('/end', 200, mentor)])
    const { endedAt } = await read()
    await post('/end', 200, mentor)
    await post('/start', 409, mentor)
    await post('/join', 409, winner)
    assert.deepEqual((await read()).endedAt, endedAt)
    await call('DELETE', path, 200, mentor)
    await post('/start', 409, mentor)
    await post('/end', 409, mentor)
    assert.equal((await read()).status, 'cancelled')
  })

  it('gates live checkpoints and preserves a single mentor attendance review through finalization', async () => {
    const { loadEnv } = await import('../apps/api/src/lib/env.ts')
    const { runActivityFinalizationBatch } = await import('../apps/api/src/jobs/activity-finalization.ts')
    const anchorAt = new Date(Date.now() - 241_000)
    const { id, registrations: [reg] } = await prisma.liveClass.create({
      data: {
        mentorId, language: 'en', orgId: org.id, title: 'Four-minute checkpoint', scheduledAt: anchorAt,
        startedAt: anchorAt, status: 'live', registrations: { create: { studentId } },
      },
      include: { registrations: true },
    })
    const open = (status, token = owner) => call('POST', '/activity/sessions', status, token, { classId: id })
    await open(404, other)
    const [first, second] = await Promise.all([open(200), open(200)])
    assert.equal(first.intervalSeconds, 240)
    assert.equal(first.sessionId, second.sessionId)
    await prisma.learningActivitySession.update({ where: { id: first.sessionId }, data: {
      effectiveStartAt: anchorAt, phaseSeconds: 235,
    } })
    const path = '/activity/sessions/' + first.sessionId
    const batch = { version: 1, samples: [
      { slot: 0, sampledAt: new Date(anchorAt.getTime() + 235_000).toISOString(),
        signal: 'activity', evidence: 'learning_interaction' },
    ] }
    const checkpoint = (status, token = owner, payload = batch) => call('POST', path + '/checkpoints', status, token, payload)
    await checkpoint(403, other)
    try {
      loadEnv({ ACTIVITY_TRACKING_ENABLED: 'false' })
      await open(403)
      await checkpoint(403)
      loadEnv({ ACTIVITY_TRACKING_ENABLED: 'true', ACTIVITY_COHORT_IDS: randomUUID() })
      await open(403)
      await checkpoint(403)
    } finally {
      delete process.env.ACTIVITY_COHORT_IDS
      loadEnv({ ACTIVITY_TRACKING_ENABLED: 'true' })
    }
    await prisma.liveClass.update({ where: { id }, data: { orgId: otherOrg.id } })
    await checkpoint(404)
    await prisma.liveClass.update({ where: { id }, data: { orgId: org.id } })
    const batches = await Promise.all([checkpoint(200), checkpoint(200)])
    assert.deepEqual(batches.map(r => r.results[0].result).sort(), ['accepted', 'duplicate'])
    const reviewRoute = '/live/mentor/classes/' + id + '/attendance'
    await get(reviewRoute, 403, next)
    const { rows: [row] } = await get(reviewRoute, 200, mentor)
    assert.equal(row.meetingLinkOpenedAt, null)
    const review = { state: 'excused', reasonCode: 'technical_disruption',
      expectedRevision: row.revision, idempotencyKey: randomUUID() }
    const revise = () => call('PATCH', reviewRoute + '/' + reg.id, 200, mentor, review)
    const revisions = await Promise.all([revise(), revise()])
    assert.deepEqual(revisions[0], revisions[1])
    assert.equal(revisions[0].decision.revision, row.revision + 1)
    await call('POST', '/live/classes/' + id + '/end', 200, mentor)
    await open(409)
    const { endedAt } = await prisma.liveClass.findUniqueOrThrow({ where: { id } })
    const deps = { clock: () => new Date(endedAt.getTime() + 121_000) }
    await runActivityFinalizationBatch(app.log, deps)
    const status = await get(path, 200, owner)
    assert.equal(status.state, 'finalized')
    assert.deepEqual([status.summary.expectedCount, status.summary.deliveredCount, status.summary.observedCount], [1, 1, 1])
    assert.deepEqual(await revise(), revisions[0])
    assert.equal(await prisma.attendanceDecisionAudit.count({ where: { registrationId: reg.id, evidenceSource: 'mentor_review' } }), 1)
    assert.equal((await checkpoint(200, owner, { ...batch, samples: [{ ...batch.samples[0], slot: 1 }] })).results[0].result, 'ineligible')
  })

  it('finalizes cancelled and abandoned live sessions and keeps their summaries stable on retry', async () => {
    const { runActivityFinalizationBatch } = await import('../apps/api/src/jobs/activity-finalization.ts')
    const start = new Date(Date.now() - 3 * 3_600_000)
    const clock = () => new Date()
    for (const status of ['cancelled', 'live']) {
      const cls = await prisma.liveClass.create({ data: {
        mentorId, language: 'en', title: 'Interrupted class', status, scheduledAt: start, startedAt: start, durationMinutes: 20,
        registrations: { create: { studentId } },
      } })
      const session = await prisma.learningActivitySession.create({ data: {
        classId: cls.id, studentId, policyVersion: 'v1', phaseSeconds: 0, anchorAt: start,
        openedAt: start, effectiveStartAt: start, state: 'open',
      } })
      await Promise.all([runActivityFinalizationBatch(app.log, { clock }), runActivityFinalizationBatch(app.log, { clock })])
      const read = () => prisma.learningActivitySession.findUniqueOrThrow({ where: { id: session.id }, include: { summary: true } })
      const finalized = await read()
      assert.equal(finalized.state, status === 'cancelled' ? 'cancelled' : 'finalized')
      assert.equal(finalized.summary.expectedCount, status === 'cancelled' ? 0 : 20)
      assert.equal(finalized.summary.coverageReason, status === 'cancelled' ? 'cancelled' : 'ok')
      await runActivityFinalizationBatch(app.log, { clock })
      assert.deepEqual((await read()).summary, finalized.summary)
    }
  })

  it('restricts activity status, checkpoint and finish operations to the student', async () => {
    const { sessionId } = await call('POST', '/activity/sessions', 200, owner, { lessonId })
    const path = '/activity/sessions/' + sessionId
    const batch = { version: 1, samples: [
      { slot: 0, sampledAt: new Date().toISOString(), signal: 'activity', evidence: 'player_progress' },
    ] }
    await get(path, 403, other)
    await call('POST', path + '/checkpoints', 403, other, batch)
    await call('POST', path + '/finish', 403, other)
    await get(path, 200, owner)
    await call('POST', path + '/checkpoints', 200, owner, batch)
    await call('POST', path + '/finish', 200, owner)
  })

  it('permits mentor class detail, recording publication, withdrawal and cancellation', async () => {
    const { id } = await call('POST', '/live/classes', 201, mentor, {
      title: 'Recording class', scheduledAt: new Date(Date.now() + 60000).toISOString(),
    })
    const path = '/live/classes/' + id
    await get('/live/mentor/classes/' + id, 200, mentor)
    const { mediaId } = await call('POST', '/media', 201, mentor, { kind: 'lecture_recording' })
    await upload(mediaId, mentor, 200)
    await call('POST', path + '/recording', 200, mentor, { mediaId, durationSeconds: 60 })
    await call('DELETE', path + '/recording', 200, mentor)
    await call('DELETE', path, 200, mentor)
    await call('POST', '/live/mentor/recordings', 201, mentor, { mediaId, language: 'en', title: 'Practice' })
  })

  it('protects upload selection, owner playback, ranges and signature expiry', async () => {
    await call('POST', '/media', 400, owner, { externalId: tag })
    await call('POST', '/media', 403, owner, { kind: 'lecture_recording' })
    mediaId = (await call('POST', '/media', 201, owner, {})).mediaId
    const path = '/media/' + mediaId
    await upload(mediaId, other, 404)
    await call('POST', path + '/complete', 404, other, {})
    await call('POST', path + '/complete', 400, owner, {})
    assert.equal((await get(path, 200, owner)).playbackUrl, null)
    await upload(mediaId, owner, 200)
    await upload(mediaId, owner, 400)
    const url = (await get(path, 200, owner)).playbackUrl
    const expiry = Number(new URL(url, 'http://localhost').searchParams.get('expires'))
    assert.ok(expiry > Date.now() + 295_000 && expiry <= Date.now() + 300_000)
    const { playableUrl } = await import('../apps/api/src/lib/media.ts')
    const asset = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: mediaId } })
    const deadline = new Date(Date.now() + 1900)
    const short = await playableUrl({ ...asset, retentionUntil: deadline })
    assert.ok(Number(new URL(short, 'http://localhost').searchParams.get('expires')) <= deadline.getTime())
    assert.equal((await app.inject({ url: short })).statusCode, 200)
    await new Promise(resolve => setTimeout(resolve, 1100))
    assert.equal((await app.inject({ url: short })).statusCode, 404)
    const response = await app.inject({ url, headers: { range: 'bytes=1-3' } })
    assert.equal(response.statusCode, 206)
    assert.equal(response.body, 'bcd')
    assert.equal(response.headers['cache-control'], 'private, no-store')
    assert.equal((await app.inject({ url: url + 'x' })).statusCode, 404)
    assert.equal((await app.inject({ url: url.replace(/expires=\d+/, 'expires=1') })).statusCode, 404)
    assert.equal((await app.inject({ url: '/media/submissions/' + mediaId + '.webm' })).statusCode, 404)
    await get(path, 401)
    await get(path, 401, pending)
    const absent = await get('/media/missing', 404, owner)
    for (const token of [admin, platform, other, mentor, next]) {
      assert.deepEqual(await get(path, 404, token), absent)
    }
    await call('POST', '/submissions', 404, other, { assignmentId, mediaId })
  })

  it('ignores unsigned, forged and repeated webhook events without changing the asset', async () => {
    const read = () => prisma.mediaAsset.findUniqueOrThrow({ where: { id: mediaId } })
    const before = await read()
    for (const payload of [{}, { externalId: 'missing' }, ...Array(2).fill({
      externalId: mediaId, status: 'failed', eventId: tag, timestamp: 0,
    })]) {
      await call('POST', '/media/webhook', 404, null, payload,
        { headers: payload.eventId ? { 'x-signature': 'invalid' } : {} })
    }
    assert.deepEqual(await read(), before)
  })

  it('serializes originals, requires published feedback and rejects attempts outside the range', async () => {
    const task = await prisma.assignment.create({ data: { lessonId, title: 'Attempts', brief: 'Speak', rubric: [] } })
    const input = { assignmentId: task.id, mediaId }
    const send = () => app.inject({ method: 'POST', url: '/api/submissions', headers: headers(owner), payload: input })
    await call('POST', '/submissions', 409, owner, { ...input, attempt: 2 })
    assert.deepEqual((await Promise.all([send(), send()])).map(r => r.statusCode).sort(), [201, 409])
    await call('POST', '/submissions', 409, owner, { ...input, attempt: 2 })
    await call('POST', '/submissions', 400, owner, { ...input, attempt: 3 })
    assert.equal((await get('/curriculum/assignments/' + task.id, 200, owner)).phase, 'first_pending')
    await assert.rejects(prisma.submission.create({ data: { assignmentId: task.id, studentId, attempt: 3 } }), /submission_attempt_range/)
    await assert.rejects(prisma.submission.create({ data: { assignmentId: task.id, studentId, attempt: 2 } }), /Original review required/)
    await prisma.assignment.delete({ where: { id: task.id } })
  })

  it('keeps incomplete human reviews out of scoring and resubmission eligibility', async () => {
    const task = await prisma.assignment.create({ data: {
      lessonId, title: 'Review completeness', brief: 'Speak',
      rubric: ['pace', 'voice'].map(key => ({ key, label: key, max: 5 })),
    } })
    try {
      const { id } = await call('POST', '/submissions', 201, owner, { assignmentId: task.id, mediaId })
      for (const [scores, text] of [[{ voice: 4 }, 'Pace your introduction more slowly.'], [{ voice: 4, pace: 2 }, ' '.repeat(24)]]) {
        await call('POST', '/feedback', 400, mentor, { submissionId: id, rubricScores: scores, freeform: text })
      }
      assert.equal((await get('/curriculum/assignments/' + task.id, 200, owner)).phase, 'first_pending')
      assert.equal(await prisma.feedback.count({ where: { submissionId: id } }), 0)
    } finally { await prisma.assignment.delete({ where: { id: task.id } }) }
  })

  it('preserves concurrent weekly checks through reload and rejects ambiguous updates', async () => {
    const task = await prisma.assignment.create({ data: {
      lessonId, title: 'Plan continuity', brief: 'Speak', rubric: [{ key: 'pace', label: 'Pace', max: 5 }],
    } })
    const current = async () => (await get('/plans/current', 200, owner)).plan
    try {
      const { id } = await call('POST', '/submissions', 201, owner, { assignmentId: task.id, mediaId })
      const review = await call('POST', '/feedback', 201, mentor, {
        submissionId: id, rubricScores: { pace: 2 }, freeform: 'Slow the opening line and pause.', nextStep: 'Repeat the opening.',
      })
      const plans = await Promise.all([current(), current(), current()])
      const plan = plans[0]
      assert.ok(plans.every(p => p.id === plan.id))
      assert.deepEqual(plan.sourceFeedbackIds, [review.id])
      assert.equal(plan.items.length, 2)
      const path = '/plans/' + plan.id + '/items/'
      await Promise.all([0, 1].map(i => call('PATCH', path + i, 200, owner, { done: true })))
      assert.deepEqual((await current()).items.map(i => i.done), [true, true])
      for (const invalid of [{}, { done: 'false' }, { done: 0 }]) await call('PATCH', path + 0, 400, owner, invalid)
      await call('PATCH', path + 0, 403, mentor, { done: false })
      await call('PATCH', path + 0, 404, other, { done: false })
      await call('PATCH', path + 0, 200, owner, { done: false })
      assert.deepEqual((await current()).items.map(i => i.done), [false, true])
    } finally {
      await prisma.weeklyPlan.deleteMany({ where: { studentId } })
      await prisma.assignment.delete({ where: { id: task.id } })
    }
  })

  it('keeps cross-college review available and removes former mentor playback after switching', async () => {
    const secondClip = (await call('POST', '/media', 201, other, {})).mediaId
    await upload(secondClip, other, 200)
    await call('POST', '/submissions', 201, other, { assignmentId, mediaId: secondClip })
    assert.ok((await get('/media/' + secondClip, 200, mentor)).playbackUrl)
    await get('/media/' + secondClip, 404, owner)
    const path = '/media/' + mediaId
    const { id } = await call('POST', '/submissions', 201, owner, { assignmentId, mediaId })
    assert.ok((await get(path, 200, mentor)).playbackUrl)
    assert.ok((await get('/submissions/queue', 200, mentor)).queue.some(s => s.submissionId === id && s.playbackUrl))
    await get('/submissions/' + id, 403, next)
    await get(path, 404, next)
    await get('/submissions/' + id, 200, mentor)
    const feedback = await call('POST', '/feedback', 201, mentor, {
      submissionId: id, nextStep: 'Repeat with pauses', freeform: 'Try a brief pause after the introduction.', rubricScores: { voice: 4 },
    })
    await get('/feedback/mine', 200, owner)
    await get('/submissions/mine', 200, owner)
    const { plan } = await get('/plans/current', 200, owner)
    assert.ok(plan.derivedFromHumanFeedback)
    const item = '/plans/' + plan.id + '/items/0'
    await call('PATCH', item, 404, other, { done: true })
    await call('PATCH', item, 200, owner, { done: true })
    const subscriptions = () => prisma.subscription.findMany({ orderBy: { id: 'asc' } })
    const pricesBefore = await subscriptions()
    const switchTo = (toMentorId, reasonCode, code) =>
      call('POST', '/mentorship/switch', code, owner, { toMentorId, reasonCode })
    await switchTo(nextId, 'initial_assignment', 400)
    const original = await prisma.submission.findUniqueOrThrow({ where: { id }, include: { feedback: true } })
    const detail = () => get('/curriculum/assignments/' + assignmentId, 200, owner)
    assert.equal((await detail()).nextAttempt, 2)
    assert.equal((await get('/progress/me', 200, owner)).completedAssignments, 1)
    const resubmit = { assignmentId, mediaId, attempt: 2 }
    await call('POST', '/submissions', 409, owner, resubmit)
    const clip = (await call('POST', '/media', 201, owner, {})).mediaId
    await upload(clip, owner, 200)
    const race = async (route, token, payload) => {
      const run = () => app.inject({ method: 'POST', url: '/api/' + route, headers: headers(token), payload })
      const results = await Promise.all([run(), run()])
      assert.deepEqual(results.map(r => r.statusCode).sort(), [201, 409])
      return results.find(r => r.statusCode === 201).json()
    }
    const second = await race('submissions', owner, { ...resubmit, mediaId: clip })
    assert.equal(second.attempt, 2)
    assert.equal((await detail()).phase, 'second_pending')
    assert.equal((await detail()).score, 80)
    const weekTask = async () => (await get('/curriculum/my-week', 200, owner)).assignments.find(a => a.id === assignmentId)
    assert.equal((await weekTask()).completed, true)
    const hasPending = async token =>
      (await get('/submissions/queue', 200, token)).queue.some(s => s.submissionId === second.id)
    assert.equal(await hasPending(mentor), true)
    assert.equal(await hasPending(next), false)
    await switchTo(nextId, 'other', 200)
    await switchTo(mentorId, 'other', 429)
    const eligibility = await get('/mentorship/me', 200, owner)
    const chosen = (await get('/mentorship/history', 200, owner)).events[0]
    assert.equal(eligibility.canSwitch, false)
    assert.equal(Date.parse(eligibility.nextSwitchAt) - Date.parse(chosen.at), 7 * 86400_000)
    await get(path, 404, mentor)
    await get('/submissions/' + id, 403, mentor)
    assert.ok((await get(path, 200, next)).playbackUrl)
    assert.ok((await get('/feedback/' + feedback.id, 200, owner)).playbackUrl)
    const history = await get('/feedback/' + feedback.id, 200, mentor)
    assert.equal(history.playbackUrl, null)
    assert.ok(history.freeform)
    assert.equal(await hasPending(mentor), false)
    const queued = async () => (await get('/submissions/queue', 200, next)).queue.filter(s => s.submissionId === second.id)
    assert.deepEqual((await queued()).map(s => s.attempt), [2])
    await get('/submissions/' + second.id, 403, other)
    await get('/media/' + clip, 404, mentor)
    const review = { submissionId: second.id, nextStep: 'Repeat with pauses', freeform: 'You used a clear opening and pauses.', rubricScores: { voice: 5 } }
    await call('POST', '/feedback', 403, mentor, review)
    await call('POST', '/feedback', 403, owner, review)
    await race('feedback', next, review)
    assert.equal((await queued()).length, 0)
    await call('POST', '/feedback', 409, next, review)
    await call('POST', '/submissions', 409, owner, { ...resubmit, mediaId: clip })
    await call('POST', '/submissions', 400, owner, { ...resubmit, attempt: 3 })
    assert.deepEqual(await prisma.submission.findUniqueOrThrow({ where: { id }, include: { feedback: true } }), original)
    const final = await detail()
    assert.equal(final.phase, 'final_reviewed')
    assert.equal(final.score, 100)
    assert.equal((await weekTask()).score, 100)
    assert.equal((await get('/feedback/mine', 200, owner)).overallScore, 100)
    assert.equal(final.scoreChange, 20)
    assert.deepEqual(final.history.map(s => s.score), [100, 80])
    assert.deepEqual(final.history.map(s => s.id), [second.id, id])
    assert.ok(final.history.every(s => s.playbackUrl && s.feedbackId))
    assert.notEqual(final.history[0].playbackUrl, final.history[1].playbackUrl)
    const revised = (await get('/plans/current', 200, owner)).plan
    assert.equal(revised.items.filter(i => i.title === 'Repeat with pauses').length, 1)
    assert.equal(revised.items[0].done, true)
    await call('PATCH', item, 409, owner, { done: false })
    const revisedItem = '/plans/' + revised.id + '/items/0'
    await call('PATCH', revisedItem, 200, owner, { done: false })
    assert.equal((await get('/progress/me', 200, owner)).effort.facts.planItemsDone, 0)
    await call('PATCH', revisedItem, 200, owner, { done: true })
    const progress = await get('/progress/me', 200, owner)
    assert.equal(progress.completedAssignments, 1)
    assert.equal(progress.humanRubric.feedbackCount, 2)
    assert.equal(progress.humanRubric.score, 100)
    assert.equal(progress.effort.facts.submissionsCount, 1)
    assert.equal(progress.effort.facts.planItemsDone, 1)
    const roster = (await get('/orgs/students', 200, admin)).students[0]
    assert.deepEqual([roster.submissions, roster.reviewed], [1, 1])
    const report = await get('/orgs/report', 200, admin)
    assert.deepEqual([report.totalSubmissions, report.totalReviewed, report.reviewRate], [1, 1, 1])
    assert.deepEqual(report.skillAverages.map(s => [s.key, s.average, s.sampleSize]), [['voice', 5, 1]])
    assert.deepEqual(await subscriptions(), pricesBefore)
    const credits = await prisma.$queryRaw`SELECT evaluator_id,units FROM public.evaluation_eligibility WHERE rate_group=${id} ORDER BY attempt`
    assert.deepEqual(credits, [{ evaluator_id: mentorId, units: 1 }, { evaluator_id: nextId, units: 1 }])
    // Keep the original student's switch intact for the verification revocation test.
    const another = (await get('/auth/me', 200, other)).student.id
    await call('POST', '/mentorship/switch', 200, other, { toMentorId: nextId, reasonCode: 'other' })
    const week = 7 * 86400_000
    for (const [age, code] of [[week - 60000, 429], [week + 60000, 200]]) {
      await prisma.mentorSwitchEvent.updateMany({
        where: { studentId: another, reasonCode: 'other' },
        data: { createdAt: new Date(Date.now() - age) },
      })
      await call('POST', '/mentorship/switch', code, other, { toMentorId: mentorId, reasonCode: 'other' })
    }
    const withdrawal = await call('POST', '/consent', 201, other, { scope: 'video_recording', granted: false })
    assert.ok(withdrawal.scheduledForDeletion > 0)
    const scheduled = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: secondClip } })
    assert.ok(Math.abs(scheduled.retentionUntil.getTime() - Date.now() - week) < 60000)
    await prisma.$transaction([
      prisma.$executeRaw`SET LOCAL skillflex.decision = 'access_withdrawn'`,
      prisma.mentorProfile.update({ where: { id: nextId }, data: { isVerified: false } }),
    ])
    assert.ok(!(await get('/mentorship/mentors', 200, owner)).mentors.some(m => m.id === nextId))
    assert.equal((await get('/mentorship/me', 200, owner)).mentor, null)
    assert.equal((await get('/orgs/students', 200, admin)).students[0].currentMentor, null)
    assert.equal((await get('/mentorship/health', 200, platform)).mentors.find(m => m.mentorId === nextId).accessStatus, 'unverified')
    await get(path, 401, next)
    await get('/submissions/queue', 401, next)
    await prisma.mediaAsset.update({ where: { id: mediaId }, data: { retentionUntil: new Date(0) } })
    await get(path, 404, owner)
  })

  it('keeps rubric scales distinct, excludes drafts and omits personal details in aggregate reports', async () => {
    const add = title => prisma.assignment.create({ data: {
      lessonId, title, brief: 'Synthetic', rubric: [{ key: 'voice', label: 'Voice', max: 10 }],
    } })
    const task = await add('Ten point task')
    const draft = await add('Draft')
    try {
      await prisma.submission.create({ data: { assignmentId: draft.id, studentId, status: 'draft' } })
      await prisma.submission.create({ data: {
        assignmentId: task.id, studentId, status: 'reviewed', submittedAt: new Date(),
        feedback: { create: { mentorId, rubricScores: { voice: 8 }, freeform: 'Private synthetic assessment.' } },
      } })
      const report = await get('/orgs/report', 200, admin)
      assert.deepEqual(report.skillAverages.map(s => [s.key, s.max, s.average, s.sampleSize]).sort((a,b) => a[1]-b[1]),
        [['voice', 5, 5, 1], ['voice', 10, 8, 1]])
      assert.deepEqual([report.cohortSize, report.totalSubmissions, report.totalReviewed, report.reviewRate], [1, 2, 2, 1])
      const row = (await get('/orgs/students', 200, admin)).students[0]
      assert.deepEqual([row.submissions, row.reviewed], [2, 2])
      for (const value of [studentId, student.email, 'Private synthetic assessment.', 'playbackUrl', 'rubricScores']) {
        assert.ok(!JSON.stringify(report).includes(value))
      }
      for (const actor of [admin, platform]) {
        await get('/submissions/queue', 403, actor)
        await get('/feedback/mine', 403, actor)
      }
    } finally {
      await prisma.assignment.deleteMany({ where: { id: { in: [task.id, draft.id] } } })
    }
  })

  it('purges only the matching local object and preserves the expired row', async () => {
    const { purgeExpiredMedia } = await import('../apps/api/src/jobs/retention.ts')
    const unauthorized = await app.inject({ url: '/api/internal/retention' })
    assert.equal(unauthorized.statusCode, 401)
    const { stat } = await import('node:fs/promises')
    const asset = () => prisma.mediaAsset.findUniqueOrThrow({ where: { id: mediaId } })
    const { localPath } = await asset()
    const set = data => prisma.mediaAsset.update({ where: { id: mediaId }, data })
    await set({ localPath: localPath + '.unrelated' })
    await purgeExpiredMedia(app.log)
    assert.equal((await asset()).deletedAt, null)
    await set({ localPath, provider: 'r2' })
    await purgeExpiredMedia(app.log)
    assert.equal((await asset()).deletedAt, null)
    assert.ok((await stat(localPath)).isFile())
    await set({ provider: 'local' })
    await purgeExpiredMedia(app.log)
    assert.ok((await asset()).deletedAt)
    await assert.rejects(stat(localPath), { code: 'ENOENT' })
  })

  it('preserves published lecture playback and checks current institution visibility', async () => {
    const { mediaId } = await call('POST', '/media', 201, mentor, { kind: 'lecture_recording' })
    await upload(mediaId, mentor, 200)
    await prisma.mediaAsset.update({ where: { id: mediaId }, data: { durationSeconds: 60 } })
    const { id } = await call('POST', '/live/recorded-lectures', 201, mentor, { mediaId, language: 'en', title: 'Practice' })
    const path = '/live/classes/' + id
    assert.ok((await get(path, 200, owner)).class.recordingPlaybackUrl)
    const progress = watchedSeconds => call('POST', '/live/recordings/' + id + '/progress', 200, owner, { watchedSeconds })
    await Promise.all([progress(5), progress(54), progress(20)])
    const completed = await progress(10)
    assert.equal(completed.watchedSeconds, 54)
    assert.ok(completed.completedAt)
    assert.equal((await progress(60)).completedAt, completed.completedAt)
    assert.equal(await prisma.liveClassRegistration.count({ where: { classId: id, studentId } }), 1)
    await prisma.liveClass.update({ where: { id }, data: { orgId: otherOrg.id } })
    await get(path, 404, owner)
    await call('POST', '/live/recordings/' + id + '/progress', 404, owner, { watchedSeconds: 60 })
    assert.ok(!(await get('/live/my-classes', 200, owner)).past.some(row => row.id === id))
    assert.ok((await get(path, 200, other)).class.recordingPlaybackUrl)
  })

  it('audits registration, operator provisioning, privileged writes and protected denials', async () => {
    const events = await prisma.$queryRaw`SELECT kind, actor_id, actor_role, target_id, institution_id, request_id, outcome
      FROM sf_audit.events WHERE occurred_at >= ${auditStart}`
    for (const kind of ['mentor_registered','mentor_approved','mentor_revoked','approval_denied',
      'privilege_denied','admin_denied','recording_denied','assignment_denied','former_mentor_denied',
      'organization_created','cohort_created','track_created','assignment_created']) {
      assert.ok(events.some(e => e.kind === kind), kind)
    }
    const provisioned = await prisma.$queryRaw`SELECT count(*)::int AS n FROM sf_audit.events e
      JOIN public.users u ON u.id=e.target_id WHERE e.kind='admin_provisioned'
      AND u.email=${email('platform_admin')}`
    assert.equal(provisioned[0].n, 1)
    if (process.env.SF_LOCAL_FIXTURES === '1') {
      const id = (await get('/auth/me', 200, platform)).id
      assert.ok(events.some(e => e.kind === 'organization_created' && e.target_id === org.id &&
        e.actor_id === id && e.actor_role === 'platform_admin' && e.request_id))
    }
    assert.ok(events.some(e => e.kind === 'former_mentor_denied' && e.outcome === 'denied'))
    assert.ok(events.some(e => e.kind === 'institution_denied'))
  })

  it('throttles unknown and known accounts across IPs, including concurrent attempts and cooldown', async () => {
    const attempt = (address, n) => app.inject({
      method: 'POST', url: '/api/auth/login', remoteAddress: '192.0.2.' + n,
      payload: { email: address, password: 'wrong' },
    })
    for (let i = 0; i < 4; i++) assert.ok(await login('other'))
    const missing = await attempt(email('unknown'), 1)
    const bad = await attempt(student.email.toUpperCase(), 2)
    assert.equal(bad.statusCode, 401)
    assert.deepEqual(missing.json(), bad.json())
    const attempts = await Promise.all([3, 4, 5].map(n => attempt(student.email, n)))
    assert.deepEqual(attempts.map(r => r.statusCode).sort(), [401, 401, 429])
    const blocked = attempts.find(r => r.statusCode === 429)
    assert.ok(Number(blocked.headers['retry-after']) > 0)
    await new Promise(resolve => setTimeout(resolve, 3100))
    assert.ok(await login('student'))
  })

  it('ignores spoofed forwarding headers for registration and login budgets', async () => {
    for (const [route, limit] of [['register', 20], ['login', 50]]) {
      for (let i = 0; i <= limit; i++) {
        const res = await app.inject({
          method: 'POST', url: '/api/auth/' + route, remoteAddress: '192.0.2.200',
          headers: { 'x-forwarded-for': '192.0.2.' + i, 'cf-connecting-ip': '192.0.2.' + i,
            'x-vercel-forwarded-for': '192.0.2.' + i }, payload: {},
        })
        assert.equal(res.statusCode, i === limit ? 429 : 400)
      }
    }
  })

  it('shares the global ceiling between login and registration across app instances', async () => {
    // Earlier requests have consumed at least one slot under this process's unique key.
    const { buildApp } = await import('../apps/api/src/app.ts')
    const { loadEnv } = await import('../apps/api/src/lib/env.ts')
    const previous = process.env.AUTH_GLOBAL_PER_MINUTE
    process.env.AUTH_GLOBAL_PER_MINUTE = '1'
    const peer = await buildApp()
    try {
      await app.inject({ method: 'POST', url: '/api/auth/login', payload: {} })
      const res = await peer.inject({ method: 'POST', url: '/api/auth/register', payload: {} })
      assert.equal(res.statusCode, 429)
      assert.ok(Number(res.headers['retry-after']) > 0)
    } finally {
      await peer.close()
      process.env.AUTH_GLOBAL_PER_MINUTE = previous
      loadEnv()
    }
  })

  it('rejects unpublished assignment identifiers, stale requests and unpublished parent tracks', async () => {
    const assignment = '/curriculum/assignments/' + assignmentId
    const visibleAssignment = await get(assignment, 200, owner)
    const reviewedAttempt = visibleAssignment.history.find(s => s.feedbackId)
    const plan = (await get('/plans/current', 200, owner)).plan
    const hidden = async () => {
      await get(assignment, 404, owner)
      await get(assignment, 200, platform)
      await get(assignment, 200, mentor)
      await get(assignment, 401, null)
      await call('POST', '/submissions', 404, owner, { assignmentId, mediaId })
      await get('/submissions/' + reviewedAttempt.id, 404, owner)
      await get('/feedback/' + reviewedAttempt.feedbackId, 404, owner)
      if (plan) await call('PATCH', '/plans/' + plan.id + '/items/0', 404, owner, { done: true })
      const week = await get('/curriculum/my-week', 200, owner)
      assert.ok(!week.assignments.some(a => a.id === assignmentId))
    }
    await prisma.assignment.update({ where: { id: assignmentId }, data: { isPublished: false } })
    try {
      await hidden()
      const lesson = await get('/curriculum/lessons/' + lessonId, 200, owner)
      assert.ok(!lesson.assignments.some(a => a.id === assignmentId))
    } finally {
      await prisma.assignment.update({ where: { id: assignmentId }, data: { isPublished: true } })
    }
    await prisma.track.update({ where: { id: trackId }, data: { isPublished: false } })
    try {
      await hidden()
      await get('/curriculum/lessons/' + lessonId, 404, owner)
    } finally {
      await prisma.track.update({ where: { id: trackId }, data: { isPublished: true } })
    }
  })

  it('confirms only committed support messages and deduplicates user-scoped retries', async () => {
    const { supportEngine } = await import('../apps/api/src/modules/support/engine.ts')
    const id = (await get('/auth/me', 200, owner)).id
    const requestId = randomUUID()
    const payload = { message: 'Can you help with the assignment page?', requestId }
    const original = supportEngine.reply
    try {
      supportEngine.reply = async () => { throw new Error('private database path and secret') }
      const saved = await call('POST', '/support/chat', 200, owner, payload)
      assert.equal(saved.saved, true)
      assert.equal(saved.reply, null)
      assert.equal(await prisma.supportMessage.count({ where: { userId: id, requestId } }), 1)
      supportEngine.reply = async () => 'Open the assignments page.'
      const send = () => call('POST', '/support/chat', 200, owner, payload)
      const retried = await Promise.all([send(), send()])
      assert.ok(retried.every(r => r.reply === 'Open the assignments page.'))
      assert.equal(await prisma.supportMessage.count({ where: { userId: id, requestId } }), 2)
      await call('POST', '/support/chat', 409, owner, { ...payload, message: 'Different message' })
      const otherThread = await get('/support/history', 200, other)
      assert.ok(otherThread.messages.every(m => m.body !== payload.message))
      await prisma.$executeRawUnsafe('ALTER TABLE public.support_messages RENAME TO support_unavailable_test')
      try {
        const failed = await app.inject({ method: 'POST', url: '/api/support/chat', headers: headers(owner), payload: { ...payload, requestId: randomUUID() } })
        assert.ok(failed.statusCode >= 500)
        assert.equal(failed.json().saved, undefined)
        assert.ok(!failed.body.includes('support_messages'))
      } finally {
        await prisma.$executeRawUnsafe('ALTER TABLE public.support_unavailable_test RENAME TO support_messages')
      }
    } finally {
      supportEngine.reply = original
    }
  })

  it('returns safe validation, authentication, framework, database and unexpected errors', async () => {
    const marker = 'PRIVATE_DIAGNOSTIC SQL SELECT /etc/config db.example.test'
    const { buildApp } = await import('../apps/api/src/app.ts')
    const peer = await buildApp()
    peer.get('/test-unexpected', async () => { throw new Error(marker) })
    peer.get('/test-client', async () => { throw Object.assign(new Error(marker), { statusCode: 400 }) })
    peer.get('/test-db', async () => { throw Object.assign(new Error(marker), { code: 'P1001' }) })
    try {
      for (const [path, status, code] of [
        ['/test-unexpected', 500, 'INTERNAL'], ['/test-client', 400, 'BAD_REQUEST'],
        ['/test-db', 503, 'DB_UNAVAILABLE'],
      ]) {
        const res = await peer.inject({ url: path })
        assert.equal(res.statusCode, status)
        assert.equal(res.json().error.code, code)
        assert.equal(res.headers['x-skillflex-error'], '1')
        assert.ok(!res.body.includes('PRIVATE_DIAGNOSTIC'))
      }
      const badJson = await peer.inject({ method: 'POST', url: '/api/auth/login', headers: { 'content-type': 'application/json' }, payload: '{"PRIVATE_DIAGNOSTIC":' })
      assert.equal(badJson.statusCode, 400)
      assert.ok(!badJson.body.includes('PRIVATE_DIAGNOSTIC'))
      await get('/curriculum/my-week', 401, null)
      await get('/orgs/report', 403, owner)
    } finally { await peer.close() }
  })

  it('preserves support throttling and rejects stale roles and deactivated users', async () => {
    const { id } = await get('/auth/me', 200, owner)
    await prisma.supportMessage.createMany({ data: Array.from({ length: 30 },
      () => ({ userId: id, sender: 'user', body: 'Help' })) })
    await call('POST', '/support/chat', 429, owner, { message: 'Help' })
    await get('/auth/me', 401, owner + 'x')
    await prisma.user.update({ where: { id }, data: { isActive: false } })
    await get('/auth/me', 401, owner)
    await prisma.user.update({ where: { email: email('platform_admin') }, data: { role: 'student' } })
    await get('/mentorship/health', 401, platform)
  })
})

it('refuses local storage, weak secrets, public domains and invalid limits in production', async () => {
  const { loadEnv } = await import('../apps/api/src/lib/env.ts')
  const saved = { ...process.env }
  try {
    process.env.NODE_ENV = 'production'
    process.env.DATABASE_URL = 'postgresql://localhost/test'
    process.env.MEDIA_PROVIDER = 'local'
    process.env.JWT_SECRET = randomUUID()
    assert.throws(() => loadEnv(), /MEDIA_PROVIDER/)
    process.env.JWT_SECRET = 'dev-only-' + randomUUID()
    assert.throws(() => loadEnv(), /JWT_SECRET/)
    process.env.R2_PUBLIC_BASE_URL = 'https://example.test'
    assert.throws(() => loadEnv(), /R2_PUBLIC_BASE_URL/)
    process.env.AUTH_LOGIN_FAILURES = '0'
    assert.throws(() => loadEnv(), /AUTH_LOGIN_FAILURES/)
  } finally {
    process.env = saved
  }
})
