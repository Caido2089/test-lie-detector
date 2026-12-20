import test from 'node:test'
import assert from 'node:assert/strict'
import { baseline, evaluate } from '../dist/stability.js'
import { changedLines, hunks } from '../dist/changes.js'
import { plan } from '../dist/project.js'
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
const passed = { state: 'passed', tests: ['a', 'b'] }
const failed = { ...passed, state: 'failed', failedTests: ['a'] }
function sequence(...runs) {
  return async () => runs.shift()
}
test('failure in the original suite stops verification', async () => {
  await assert.rejects(
    baseline(sequence(passed, failed), 2),
    /Unstable baseline/,
  )
})
test('changing test sets stop the baseline', async () => {
  await assert.rejects(
    baseline(sequence(passed, { ...passed, tests: ['c', 'd'] }), 2),
    /Unstable baseline/,
  )
})
test('an intermittent kill has no credit', async () => {
  const v = await evaluate(sequence(failed, passed), 2, passed.tests)
  assert.equal(v.status, 'unstable')
})
test('different failing tests are not confirmation', async () => {
  const v = await evaluate(
    sequence(failed, { ...failed, failedTests: ['b'] }),
    2,
    passed.tests,
  )
  assert.equal(v.status, 'unstable')
})
test('repeated kill records the test responsible', async () => {
  const v = await evaluate(sequence(failed, failed, failed), 3, passed.tests)
  assert.equal(v.status, 'killed')
  assert.deepEqual(v.failedTests, ['a'])
  assert.equal(v.attempts, 3)
})
test('a late timeout stays inconclusive', async () => {
  const v = await evaluate(
    sequence(failed, { state: 'timeout', tests: [] }),
    2,
    passed.tests,
  )
  assert.equal(v.status, 'timeout')
})
test('deletions do not select adjacent code', () => {
  assert.deepEqual(hunks('@@ -2,4 +1,0 @@\n@@ -8 +6 @@\n@@ -10 +9,2 @@'), [
    [6, 6],
    [9, 10],
  ])
})
test('actual Git changes include untracked files and literal paths in subdirectories', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'git-plan-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', args, { cwd, stdio: 'pipe' })
  git('init', '-q')
  const root = join(cwd, 'lib')
  mkdirSync(root)
  const f = join(root, 'calc [a].ts')
  writeFileSync(f, 'const x = 1 + 1\nconst y = 2 * 3\n')
  git('add', '.')
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=test@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'base',
  )
  writeFileSync(f, 'const x = 1 + 1\nconst y = 4 * 3\n')
  writeFileSync(join(root, 'new.ts'), 'const z=1+2')
  const files = ['calc [a].ts', 'new.ts']
  const map = changedLines(root, 'HEAD', files)
  assert.deepEqual(
    plan(root, files, 10, false, map).selected.map((m) => m.line),
    [2, 1],
  )
  assert.throws(() => changedLines(root, '--help', files))
})
