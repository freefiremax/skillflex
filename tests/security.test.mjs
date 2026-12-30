import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import bcrypt from 'bcryptjs'
import { registerSchema } from '@skillflex/shared'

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
    const switchTo = (toMentorId, reasonCode, code) =>
      call('POST', '/mentorship/switch', code, owner, { toMentorId, reasonCode })
    await switchTo(nextId, 'initial_assignment', 400)
    await switchTo(nextId, 'other', 200)
    await switchTo(mentorId, 'other', 429)
    await get(path, 404, mentor)
    await get('/submissions/' + id, 403, mentor)
    assert.ok((await get(path, 200, next)).playbackUrl)
    assert.ok((await get('/feedback/' + feedback.id, 200, owner)).playbackUrl)
    const history = await get('/feedback/' + feedback.id, 200, mentor)
    assert.equal(history.playbackUrl, null)
    assert.ok(history.freeform)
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
    await get(path, 401, next)
    await get('/submissions/queue', 401, next)
    await prisma.mediaAsset.update({ where: { id: mediaId }, data: { retentionUntil: new Date(0) } })
    await get(path, 404, owner)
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
    const { id } = await call('POST', '/live/recorded-lectures', 201, mentor, { mediaId, language: 'en', title: 'Practice' })
    const path = '/live/classes/' + id
    assert.ok((await get(path, 200, owner)).class.recordingPlaybackUrl)
    await call('POST', '/live/recordings/' + id + '/progress', 200, owner, { watchedSeconds: 5 })
    await prisma.liveClass.update({ where: { id }, data: { orgId: otherOrg.id } })
    await get(path, 404, owner)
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
