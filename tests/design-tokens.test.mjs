import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

test('web styles define all CSS variables referenced without fallbacks', () => {
  const root = fileURLToPath(new URL('../apps/web/src/', import.meta.url))
  const source = readdirSync(root, { recursive: true })
    .filter(path => /\.(css|tsx?)$/.test(path))
    .map(path => readFileSync(join(root, path), 'utf8')).join('\n')
  const definitions = new Set([...source.matchAll(/(--[\w-]+)\s*:/g)].map(match => match[1]))
  const uses = new Set([...source.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].map(match => match[1]))
  assert.deepEqual([...uses].filter(name => !definitions.has(name)), [])
})
