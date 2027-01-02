import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

export async function verifyPeer({ call, prisma, mentor, next, owner, other, admin, mentorId, studentId, org, headers, app }) {
  const { id } = await prisma.liveClass.create({ data: {
    title: 'Synthetic room', mentorId, language: 'en', scheduledAt: new Date(), orgId: org.id,
    registrations: { create: { studentId } },
  } })
  const path = '/live/classes/' + id
  const check = (token, code, body) => call('POST', path + '/peer', code, token, body)
  await check(mentor, 403)
  await call('POST', path + '/start', 200, mentor)
  for (const actor of [next, other, admin]) await check(actor, 403)
  for (const [sender, receiver] of [[mentor, owner], [owner, mentor]]) {
    const query = { nonce: randomUUID(), studentPeer: randomUUID() }
    const { proof } = await check(sender, 200, query)
    assert.equal((await check(receiver, 200, { ...query, proof })).ok, true)
    await check(sender, 403, { ...query, proof })
    await check(receiver, 403, { ...query, proof, nonce: randomUUID() })
    await check(receiver, 403, { ...query, proof, studentPeer: randomUUID() })
  }
  await call('POST', path + '/end', 200, mentor)
  for (const actor of [mentor, owner]) await check(actor, 403)
  const { mediaId } = await call('POST', '/media', 201, mentor, { kind: 'lecture_recording' })
  await call('POST', '/media/' + mediaId + '/upload', 400, mentor,
    Buffer.from('--test\r\nContent-Disposition: form-data; name="file"; filename="empty.webm"\r\nContent-Type: video/webm\r\n\r\n\r\n--test--\r\n'),
    { headers: { ...headers(mentor), 'content-type': 'multipart/form-data; boundary=test' } })
  assert.equal((await prisma.mediaAsset.findUniqueOrThrow({ where: { id: mediaId } })).status, 'failed')
  await call('POST', path + '/recording', 400, mentor, { mediaId })

  // A retry uses a fresh reservation. Never publish the failed object.
  const retry = await call('POST', '/media', 201, mentor, { kind: 'lecture_recording' })
  await call('POST', '/media/' + retry.mediaId + '/upload', 200, mentor,
    Buffer.from('--test\r\nContent-Disposition: form-data; name="file"; filename="clip.webm"\r\nContent-Type: video/webm\r\n\r\nabcdef\r\n--test--\r\n'),
    { headers: { ...headers(mentor), 'content-type': 'multipart/form-data; boundary=test' } })
  await call('POST', path + '/recording', 200, mentor, { mediaId: retry.mediaId, durationSeconds: 60 })
  const url = (await call('GET', path, 200, owner)).class.recordingPlaybackUrl
  await call('GET', path, 404, other)
  await call('GET', '/media/' + retry.mediaId, 404, owner)
  assert.equal((await app.inject({ url, headers: { range: 'bytes=-' } })).statusCode, 416)
  assert.equal((await app.inject({ url, headers: { range: 'bytes=-3' } })).body, 'def')
  await call('DELETE', path + '/recording', 200, mentor)
  assert.equal((await call('GET', path, 200, owner)).class.recordingPlaybackUrl, null)
}
