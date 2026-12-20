#!/usr/bin/env node
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { classify, run } from './runner.js'
import { discover, plan, snapshot, inCopy, pool } from './project.js'
import { paint, page, plain } from './view.js'

function integer(key: string, s: string, min: number, max: number) {
  const n = Number(s)
  if (!/^\d+$/.test(s) || !Number.isInteger(n) || n < min || n > max)
    throw Error(key + ' expects ' + min + '..' + max)
  return n
}
async function main() {
  const { values: v, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      runner: { type: 'string', default: 'vitest' },
      limit: { type: 'string', default: '10' },
      workers: { type: 'string', default: '1' },
      timeout: { type: 'string', default: '30' },
      'min-score': { type: 'string', default: '0' },
      json: { type: 'boolean' },
      html: { type: 'boolean' },
      help: { type: 'boolean' },
      list: { type: 'boolean' },
      'fail-on-survivor': { type: 'boolean' },
    },
  })
  if (v.help)
    return console.log(
      'test-lie-detector FILE_OR_DIR... [--runner vitest|jest|unittest] [--limit 10] [--workers 1..8] [--timeout 30] [--list] [--json | --html] [--min-score 0..100] [--fail-on-survivor]',
    )
  if (!positionals.length || (v.json && v.html) || (v.list && v.html))
    throw Error('Provide paths and one output format. See --help.')
  const limit = integer('limit', v.limit, 1, 500),
    timeout = integer('timeout', v.timeout, 1, 3600),
    workers = integer('workers', v.workers, 1, 8),
    min = integer('min-score', v['min-score'], 0, 100)
  if (!['jest', 'vitest', 'unittest'].includes(v.runner))
    throw Error('Expected jest, vitest or unittest')
  const root = realpathSync('.')
  const py = v.runner === 'unittest'
  const paths = discover(root, positionals, py)
  if (!paths.length) throw Error('No implementation files found')
  const runner = py
    ? 'unittest'
    : join(
        root,
        'node_modules',
        v.runner === 'jest' ? 'jest/bin/jest.js' : 'vitest/vitest.mjs',
      )
  const temp = mkdtempSync(join(root, 'tmp-lie-check-'))
  const controller = new AbortController()
  const cancel = () => controller.abort()
  process.on('SIGINT', cancel)
  process.on('SIGTERM', cancel)
  try {
    const source = v.list ? root : snapshot(root, temp)
    const { available, selected } = plan(source, paths, limit, py)
    if (!available) throw Error('No supported operators found')
    if (v.list)
      return console.log(
        v.json
          ? JSON.stringify({ available, selected }, null, 2)
          : selected
              .map(
                (m) =>
                  plain(m.file) +
                  ':' +
                  m.line +
                  ':' +
                  m.column +
                  ' ' +
                  m.from +
                  ' → ' +
                  (m.to || 'remove'),
              )
              .join('\n'),
      )
    if (!py && !existsSync(runner))
      throw Error('Install ' + v.runner + ' locally in the target project')
    const execute = (cwd: string) =>
      run(cwd, runner, timeout, controller.signal)
    const base = await inCopy(source, temp, null, execute)
    if (base.state !== 'passed')
      throw Error(
        'Baseline must pass: ' + base.state + ' ' + (base.reason ?? ''),
      )
    const results = await pool(
      selected,
      workers,
      controller.signal,
      async (m) => {
        const start = Date.now()
        const outcome = await inCopy(source, temp, m, execute)
        const verdict = classify(outcome, base.tests)
        return {
          ...m,
          ...verdict,
          reason:
            verdict.status === 'error' && outcome.state === 'error'
              ? 'Runner failed or returned an invalid report'
              : verdict.reason,
          ms: Date.now() - start,
        }
      },
    )
    const killed = results.filter((m) => m.status === 'killed').length
    const survived = results.filter((m) => m.status === 'survived').length
    const inconclusive = results.length - killed - survived
    const raw = killed + survived ? (100 * killed) / (killed + survived) : null
    const score = raw === null ? null : Number(raw.toFixed(2))
    const summary = {
      files: paths,
      tests: base.tests.length,
      available,
      executed: results.length,
      killed,
      survived,
      inconclusive,
      score,
    }
    const label = score === null ? 'N/A' : score + '%'
    const rows = results.map((m) => ({
      tag: m.status,
      title: m.from + ' → ' + (m.to || 'remove'),
      location: plain(m.file) + ':' + m.line + ':' + m.column,
      detail:
        m.reason ??
        (m.status === 'survived' ? m.hint : 'A test failed after this change.'),
      tone: m.status === 'killed' ? ('good' as const) : ('warn' as const),
    }))
    if (v.json) console.log(JSON.stringify({ ...summary, results }, null, 2))
    else if (v.html)
      console.log(
        page(
          'Mutation report',
          'test-lie-detector / ' + v.runner,
          summary.tests +
            ' tests • ' +
            results.length +
            ' of ' +
            available +
            ' mutations run. Inspect survivors for missing cases or equivalent changes. Inconclusive runs are excluded from the score.',
          [
            ['Score', label],
            ['Killed', killed],
            ['Survived', survived],
            ['Inconclusive', inconclusive],
          ],
          rows,
        ),
      )
    else {
      console.log(
        paint('MUTATION REPORT', 36),
        ' ',
        label,
        ' • ',
        results.length + '/' + available,
        'checked •',
        killed,
        'killed •',
        survived,
        'survived •',
        inconclusive,
        'inconclusive',
      )
      for (const row of rows) {
        console.log(
          paint(row.tag.padEnd(10), row.tone === 'good' ? 32 : 33),
          row.location,
          row.title,
        )
        if (row.tone === 'warn') console.log('  ' + row.detail)
      }
    }
    if (inconclusive) process.exitCode = 2
    else if ((survived && v['fail-on-survivor']) || (raw !== null && raw < min))
      process.exitCode = 1
  } finally {
    process.off('SIGINT', cancel)
    process.off('SIGTERM', cancel)
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
  }
}
main().catch((e) => {
  console.error(plain(e.message))
  process.exitCode = 2
})
