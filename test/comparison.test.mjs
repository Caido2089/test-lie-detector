import test from 'node:test'
import assert from 'node:assert/strict'
import { compare, identify, parseReport, schema } from '../dist/comparison.js'
import { mutations } from '../dist/mutations.js'
import { spawnSync } from 'node:child_process'
import { page } from '../dist/view.js'
import vm from 'node:vm'
const ids = (text, file = 'lib/a.ts') => identify(text, mutations(file, text))
const [id] = ids('const x = n >= 100')
const previous = (status = 'killed') =>
  new Map([[id, { status, failedTests: ['boundary'] }]])
const row = { id, status: 'survived' }

test('matches moved lines, Windows paths, BOM and indentation', () => {
  assert.deepEqual(ids('\uFEFFconst x = n >= 100'), [id])
  assert.deepEqual(ids('// moved\r\n  const x = n >= 100\r\n', 'lib\\a.ts'), [
    id,
  ])
})
test('new threshold, file and duplicate edits do not inherit approval', () => {
  assert.notEqual(ids('const x = n >= 101')[0], id)
  assert.notEqual(ids('const x = n >= 100', 'lib/b.ts')[0], id)
  const a = ids('return x + y\nreturn x + y')
  assert.notEqual(a[0], a[1])
  assert.notEqual(a[0], ids('\nreturn x + y\nreturn x + y')[0])
})
test('the previous failing test is attached to regressions', () => {
  const r = compare([row], previous())
  assert.equal(r.comparison.regressions, 1)
  assert.equal(r.comparison.newSurvivors, 1)
  assert.deepEqual(r.results[0].previousFailures, ['boundary'])
})
test('known survivors are allowed by the incremental gate', () => {
  const r = compare([row], previous('survived'))
  assert.equal(r.comparison.newSurvivors, 0)
  assert.equal(r.comparison.known, 1)
})
test('an earlier timeout cannot grant approval', () => {
  const r = compare([row], previous('timeout'))
  assert.equal(r.comparison.regressions, 0)
  assert.equal(r.comparison.unmatched, 1)
})
test('only an observed kill counts as a fix', () => {
  const r = compare([{ id, status: 'killed' }], previous('survived'))
  assert.equal(r.comparison.fixed, 1)
  for (const status of ['timeout', 'unstable', 'error']) {
    assert.equal(
      compare([{ id, status }], previous('survived')).comparison.fixed,
      0,
    )
  }
  assert.equal(compare([], previous('survived')).comparison.notCompared, 1)
})
test('rejects runner mismatch, partial JSON and duplicate fingerprints', () => {
  const item = { ...row, failedTests: [] }
  const report = { schema, runner: 'jest', executed: 1, results: [item] }
  assert.equal(parseReport(report, 'jest').size, 1)
  assert.throws(() => parseReport(report, 'vitest'), /runner/)
  assert.throws(() => parseReport({ ...report, executed: 2 }, 'jest'))
  assert.throws(() =>
    parseReport({ ...report, executed: 2, results: [item, item] }, 'jest'),
  )
  assert.throws(() => parseReport({ results: [item] }, 'jest'))
})
test('the new-survivor gate requires a baseline', () => {
  const r = spawnSync(
    process.execPath,
    ['dist/cli.js', 'examples', '--fail-on-new-survivor'],
    { encoding: 'utf8' },
  )
  assert.equal(r.status, 2)
  assert.match(r.stderr, /--baseline/)
})
test('review filters work together and reset', () => {
  const rows = [
    {
      dataset: { group: 'survived', changes: '1', policy: '1' },
      textContent: 'boundary',
    },
    {
      dataset: { group: 'killed', changes: '1', policy: '0' },
      textContent: 'fixed',
    },
    {
      dataset: { group: 'survived', changes: '0', policy: '0' },
      textContent: 'known',
    },
  ]
  const tabs = ['all', 'changes', 'policy'].map((mode) => ({
    dataset: { mode },
    setAttribute() {},
  }))
  const ui = {
    select: { value: '' },
    input: { value: '' },
    output: {},
    '#reset': {},
    '#empty': {},
  }
  const document = {
    querySelector: (n) => ui[n],
    querySelectorAll: (s) => (s === 'article' ? rows : tabs),
  }
  const html = page('mutation', 'demo', '', [], [])
  vm.runInNewContext(
    html.match(/<script>([\s\S]*?)<\/script>/)[1],
    { document },
    { timeout: 2000 },
  )
  tabs[1].onclick()
  assert.equal(ui.output.textContent, '2 / 3')
  tabs[2].onclick()
  assert.equal(ui.output.textContent, '1 / 3')
  ui.input.value = 'fixed'
  ui.input.oninput()
  assert.equal(ui['#empty'].hidden, false)
  ui['#reset'].onclick()
  assert.equal(ui.output.textContent, '3 / 3')
})
