import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { inCopy } from '../dist/project.js'
import { mutations } from '../dist/mutations.js'
import { interpret } from '../dist/runner.js'

test('removing negation does not merge an identifier with return', async (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'boundary-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const src = mkdtempSync(join(temp, 'src-'))
  const text = 'function f(x){return!x}'
  writeFileSync(join(src, 'x.js'), text)
  await inCopy(src, temp, mutations('x.js', text)[0], async (cwd) => {
    assert.equal(
      readFileSync(join(cwd, 'x.js'), 'utf8'),
      'function f(x){return x}',
    )
  })
})
test('a process crash with inconsistent reporter data is inconclusive', () => {
  const data = {
    testResults: [
      { name: 'a', assertionResults: [{ status: 'failed', fullName: 't' }] },
    ],
    success: false,
    numFailedTests: 1,
  }
  assert.equal(interpret(data, null, 'cwd').state, 'error')
  assert.equal(interpret(data, 1, 'cwd').state, 'failed')
})
