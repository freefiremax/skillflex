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
  let app, prisma, storage, org, otherOrg, admin, platform, owner, other, pending, mentor, next
  let mentorId, nextId, pendingId, studentId, assignmentId, mediaId, trackId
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
      STORAGE_DIR: storage, MEDIA_PROVIDER: 'local', JWT_SECRET: randomUUID(),
      AUTH_REGISTER_PER_IP: '20', AUTH_LOGIN_PER_IP: '50', AUTH_LOGIN_FAILURES: '3',
      AUTH_LOGIN_WINDOW_SECONDS: '3', AUTH_REGISTER_WINDOW_SECONDS: '3600', AUTH_GLOBAL_PER_MINUTE: '600',
    })
    ;({ prisma } = await import('@skillflex/db'))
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
    const track = await prisma.track.create({ data: { slug: tag, title: 'Testing', isPublished: true } })
    trackId = track.id
    const module = await prisma.module.create({ data: { title: 'Test', trackId } })
    const lesson = await prisma.lesson.create({ data: { moduleId: module.id, title: 'Lesson' } })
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
    for (const path of ['/mentorship/students', '/submissions/queue', '/auth/me']) await get(path, 403, pending)
    await call('PATCH', '/mentorship/profile', 403, pending, { isVerified: true })
    const approved = await createMentor('mentor')
    mentorId = approved.id
    await prisma.mentorProfile.update({ where: { id: mentorId }, data: { isVerified: true } })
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
    await call('POST', '/mentorship/switch', 404, owner, { toMentorId: pendingId, reasonCode: 'other' })
    await register({ ...student, email: student.email.toUpperCase() }, 409)
    assert.ok(await login('student'))
    other = (await register({ ...student, email: email('other'), orgSlug: otherOrg.slug }, 201)).token
    assert.equal((await get('/orgs/students', 200, admin)).students.length, 1)
    assert.equal((await get('/mentorship/me', 200, other)).mentor.id, mentorId)
    const second = await createMentor('second')
    nextId = second.id
    await prisma.mentorProfile.update({ where: { id: nextId }, data: { isVerified: true } })
    next = await login('second')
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
    await get(path, 403, pending)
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
      submissionId: id, freeform: 'Try a brief pause after the introduction.', rubricScores: { voice: 4 },
    })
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
    await prisma.mentorProfile.update({ where: { id: nextId }, data: { isVerified: false } })
    await get(path, 403, next)
    await get('/submissions/queue', 403, next)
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
    await prisma.liveClassRegistration.create({ data: { classId: id, studentId } })
    await prisma.liveClass.update({ where: { id }, data: { orgId: otherOrg.id } })
    await get(path, 404, owner)
    assert.ok(!(await get('/live/my-classes', 200, owner)).past.some(row => row.id === id))
    assert.ok((await get(path, 200, other)).class.recordingPlaybackUrl)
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
