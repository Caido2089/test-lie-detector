import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fingerprint } from '../dist/incremental.js'

test('cache invalidation includes test contents, runner and test identities', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tld-cache-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'price.test.js')
  writeFileSync(file, 'a')
  const key = fingerprint(dir, ['jest', ['price']])
  assert.equal(fingerprint(dir, ['jest', ['price']]), key)
  assert.notEqual(fingerprint(dir, ['vitest', ['price']]), key)
  assert.notEqual(fingerprint(dir, ['jest', ['discount']]), key)
  writeFileSync(file, 'b')
  assert.notEqual(fingerprint(dir, ['jest', ['price']]), key)
})
