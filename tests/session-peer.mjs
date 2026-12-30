// Invoked by auth-sessions.test.mjs over a private IPC channel.
import { buildApp } from '../apps/api/src/app.ts'
import { prisma } from '@skillflex/db'

const app = await buildApp()
process.on('message', async token => {
  if (token === null) {
    await app.close()
    await prisma.$disconnect()
    process.disconnect()
    return
  }
  const res = await app.inject({ url: '/api/auth/me', headers: { authorization: 'Bearer ' + token } })
  process.send(res.statusCode)
})
