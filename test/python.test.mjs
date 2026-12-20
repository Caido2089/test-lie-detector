import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { python, pythonPlan } from '../dist/python.js'

const skip =
  !process.env.TLD_PYTHON && spawnSync(python, ['-I', '--version']).status !== 0
    ? 'No Python installed'
    : false
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'unittest-case-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test(
  'Python positions match UTF-16, UTF-8 BOM, CRLF and non-ASCII text',
  { skip },
  (t) => {
    const dir = fixture(t)
    const text = '\ufeff# 😀 >=\r\nα = "🐈"; x=1 < 2 <= 3 and True\r\n'
    writeFileSync(join(dir, 'case.py'), text)
    const [ops] = pythonPlan(dir, ['case.py'])
    assert.deepEqual(
      ops.map((m) => text.slice(m.start, m.end)),
      ['<', '<=', 'and', 'True'],
    )
  },
)
test(
  'unittest integration isolates mutants and detects a missing boundary',
  { skip },
  () => {
    const r = spawnSync(
      process.execPath,
      [
        resolve('dist/cli.js'),
        '.',
        '--runner',
        'unittest',
        '--workers',
        '2',
        '--json',
      ],
      { encoding: 'utf8', cwd: 'examples/python', timeout: 90000 },
    )
    assert.equal(r.status, 0, r.stderr)
    const report = JSON.parse(r.stdout)
    assert.equal(report.score, 50)
    assert.deepEqual(
      report.results.map((m) => m.status),
      ['killed', 'survived'],
    )
  },
)
test('a broken Python suite fails the baseline', { skip }, (t) => {
  const cwd = fixture(t)
  writeFileSync(join(cwd, 'maths.py'), 'x = 2 + 3')
  writeFileSync(
    join(cwd, 'test_math.py'),
    'import unittest\nclass Case(unittest.TestCase):\n def test_no(self): self.fail()',
  )
  const r = spawnSync(
    process.execPath,
    [resolve('dist/cli.js'), '.', '--runner', 'unittest'],
    { cwd, encoding: 'utf8' },
  )
  assert.equal(r.status, 2)
  assert.match(r.stderr, /Baseline must pass/)
})
