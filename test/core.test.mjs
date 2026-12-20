import test from 'node:test'
import assert from 'node:assert/strict'
import { mutations } from '../dist/mutations.js'
import { pool, plan, discover, inCopy } from '../dist/project.js'
import { interpret, classify, run } from '../dist/runner.js'
import { page } from '../dist/view.js'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'test-lie-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('skip type literals, comments and string content', () => {
  const ops = mutations(
    'a.ts',
    'type Flag = true; const x = !ready || false; const label="a + b"; // a === b',
  )
  assert.deepEqual(
    ops.map((m) => m.from),
    ['!', '||', 'false'],
  )
})
test('numeric boundary produces concrete cases', () =>
  assert.match(mutations('p.js', 'x >= 100')[0].hint, /99 and 101/))
test('select across files before repeating a file', (t) => {
  const dir = fixture(t)
  for (const name of ['a.js', 'b.ts', 'x.test.js', 'd.d.ts', 'x.config.ts'])
    writeFileSync(join(dir, name), 'a + b * c')
  const files = discover(dir, [dir, join(dir, 'a.js')])
  const p = plan(dir, files, 2)
  assert.equal(p.available, 4)
  assert.deepEqual(
    p.selected.map((m) => m.file),
    ['a.js', 'b.ts'],
  )
})
test('working copies do not share writes', async (t) => {
  const src = fixture(t),
    dir = fixture(t)
  writeFileSync(join(src, 'x.js'), 'true')
  await inCopy(src, dir, mutations('x.js', 'true')[0], async (cwd) =>
    assert.equal(readFileSync(join(cwd, 'x.js'), 'utf8').trim(), 'false'),
  )
  assert.equal(readFileSync(join(src, 'x.js'), 'utf8'), 'true')
})
test('bounded pool retains order', async () => {
  let active = 0,
    peak = 0
  const r = await pool(
    [45, 5, 5],
    2,
    new AbortController().signal,
    async (n) => {
      peak = Math.max(++active, peak)
      await delay(n)
      active--
      return n
    },
  )
  assert.equal(peak, 2)
  assert.deepEqual(r, [45, 5, 5])
})
test('changed test identity is inconclusive even with the same count', () => {
  assert.equal(
    classify({ state: 'passed', tests: ['a'] }, ['b']).status,
    'error',
  )
})
test('infrastructure errors do not count as kills', () => {
  assert.equal(
    interpret(
      { testResults: [{ testExecError: {} }], numFailedTests: 1 },
      1,
      '.',
    ).state,
    'error',
  )
  assert.equal(interpret({}, 0, '.').state, 'error')
})
test('runner normalizes Windows separators', () => {
  const d = {
    success: true,
    numPassedTests: 1,
    testResults: [
      {
        name: 'C:/a/test.js',
        assertionResults: [{ status: 'passed', fullName: 'x' }],
      },
    ],
  }
  assert.deepEqual(interpret(d, 0, 'C:\\a').tests, ['/test.js::x'])
})
test('runner times out a hanging process', async (t) => {
  const dir = fixture(t),
    file = join(dir, 'wait.cjs')
  writeFileSync(file, 'setInterval(()=>{},1000)')
  assert.equal(
    (await run(dir, file, 1, new AbortController().signal)).state,
    'timeout',
  )
})
test('HTML encodes user content', () => {
  assert.doesNotMatch(page('<img src=x>', 'demo', '', [], []), /<img src=x>/)
})
