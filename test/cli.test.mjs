import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { mutations } from '../dist/mutations.js'

test('only binary expressions are changed, including nested expressions', () => {
  const text = '// a + b\nconst flag: boolean = a >= 2 && b !== "a - b"'
  const ops = mutations('sample.ts', text)
  assert.deepEqual(
    ops.map((m) => m.from),
    ['>=', '&&', '!=='],
  )
  for (const m of ops) {
    assert.equal(text.slice(m.start, m.end), m.from)
    assert.equal(m.line, 2)
  }
})
test('invalid arguments fail before running tests', () => {
  const result = spawnSync(process.execPath, [
    'dist/cli.js',
    'examples/price.cjs',
    '--limit',
    '0',
  ])
  assert.equal(result.status, 2)
})
for (const runner of ['jest', 'vitest']) {
  test(
    runner + ' detects a missing boundary and a caught subtraction mutation',
    () => {
      const file = 'examples/price.cjs'
      const original = readFileSync(file, 'utf8')
      const before = readdirSync('.').filter((p) =>
        p.startsWith('tmp-lie-check-'),
      )
      const run = spawnSync(
        process.execPath,
        [
          'dist/cli.js',
          file,
          '--runner',
          runner,
          '--timeout',
          '75',
          '--workers',
          '2',
          '--repeat',
          runner === 'vitest' ? '2' : '1',
          ...(runner === 'vitest'
            ? ['--baseline', 'examples/approved.json', '--fail-on-new-survivor']
            : ['--fail-on-survivor']),
          '--json',
        ],
        { encoding: 'utf8', timeout: 120000 },
      )
      assert.equal(run.status, 1, run.stderr || run.stdout)
      const report = JSON.parse(run.stdout)
      assert.deepEqual(
        report.results.map((m) => m.status),
        ['survived', 'killed'],
      )
      if (runner === 'vitest') {
        assert.equal(report.comparison.regressions, 1)
        assert.equal(report.comparison.unmatched, 0)
        assert.match(report.results[0].previousFailures[0], /exact threshold/)
      }
      assert.equal(report.score, 50)
      assert.deepEqual(report.results[0].example.args, [100])
      assert.equal(report.results[1].attempts, runner === 'vitest' ? 2 : 1)
      assert.match(report.results[1].failedTests[0], /large order/)
      assert.equal(original, readFileSync(file, 'utf8'))
      assert.deepEqual(
        before,
        readdirSync('.').filter((p) => p.startsWith('tmp-lie-check-')),
      )
    },
  )
}
