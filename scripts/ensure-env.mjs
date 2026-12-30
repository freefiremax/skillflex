/**
 * Creates .env from .env.example on first run.
 *
 * Every workspace (api via dotenv, prisma via dotenv-cli, vite via its own
 * loader) reads the single .env at the repo root. Missing it is the most common
 * first-run failure, so setup creates it instead of printing advice.
 */
import { randomBytes } from 'node:crypto'
import { readFile, writeFile, access } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const target = path.join(root, '.env')
const source = path.join(root, '.env.example')

try {
  await access(target)
  console.log('  .env already exists — leaving it alone.')
} catch {
  const template = await readFile(source, 'utf8')
  const secret = randomBytes(48).toString('base64url')
  await writeFile(target, template.replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${secret}`), {
    flag: 'wx', mode: 0o600,
  })
  console.log('  Created .env with a new local JWT secret. Configure DATABASE_URL before use.')
}
