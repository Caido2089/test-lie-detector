#!/usr/bin/env node
import { witness } from './witness.js'
import { storage, fingerprint, parallelism, suites } from './incremental.js'
import {
  readFileSync,
  existsSync,
  mkdtempSync,
  realpathSync,
  rmSync,
} from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { compare, identifyPlan, readReport, schema } from './comparison.js'
import { baseline, evaluate } from './stability.js'
import { changedLines } from './changes.js'
import { run } from './runner.js'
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
      cache: { type: 'boolean' },
      history: { type: 'boolean' },
      sarif: { type: 'boolean' },
      'coverage-map': { type: 'string' },
      baseline: { type: 'string' },
      'fail-on-new-survivor': { type: 'boolean' },
      repeat: { type: 'string', default: '1' },
      since: { type: 'string' },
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
      'test-lie-detector FILE_OR_DIR... [--runner vitest|jest|unittest] [--limit 10] [--workers 1..8|auto] [--cache] [--coverage-map map.json] [--history] [--sarif] [--timeout 30] [--repeat 1..5] [--since REV] [--list] [--json | --html] [--min-score 0..100] [--fail-on-survivor] [--baseline report.json] [--fail-on-new-survivor]',
    )
  if (
    !positionals.length ||
    [v.json, v.html, v.sarif].filter(Boolean).length > 1 ||
    (v.list && (v.html || v.sarif))
  )
    throw Error('Provide paths and one output format. See --help.')
  if (v['fail-on-new-survivor'] && !v.baseline)
    throw Error('--fail-on-new-survivor requires --baseline report.json')
  if (v.baseline !== undefined && (!v.baseline || v.list))
    throw Error('Use --baseline with a report file and a test run')
  const history = v.baseline ? readReport(v.baseline, v.runner) : undefined
  const repeats = integer('repeat', v.repeat, 1, 5)
  const limit = integer('limit', v.limit, 1, 500),
    timeout = integer('timeout', v.timeout, 1, 3600),
    workers =
      v.workers === 'auto'
        ? parallelism()
        : integer('workers', v.workers, 1, 8),
    min = integer('min-score', v['min-score'], 0, 100)
  if (!['jest', 'vitest', 'unittest'].includes(v.runner))
    throw Error('Expected jest, vitest or unittest')
  const root = realpathSync('.')
  const py = v.runner === 'unittest'
  const candidates = discover(root, positionals, py)
  const changes =
    v.since === undefined ? undefined : changedLines(root, v.since, candidates)
  const paths = changes ? [...changes.keys()] : candidates
  if (changes && !paths.length && !v.list)
    throw Error(
      'No changed implementation lines. Use --list to inspect the plan.',
    )
  if (!candidates.length) throw Error('No implementation files found')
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
    const { available, selected } = plan(source, paths, limit, py, changes)
    if (!available && !v.list) throw Error('No supported operators found')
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
    const base = await baseline(
      () => inCopy(source, temp, null, execute),
      repeats,
    )
    const db = v.cache || v.history ? storage() : undefined
    const prefix =
      v.cache && repeats === 1
        ? fingerprint(source, [runner, timeout, base.tests])
        : undefined
    const map = v['coverage-map']
      ? JSON.parse(
          readFileSync(v['coverage-map'], 'utf8').replace(/^\uFEFF/, ''),
        )
      : null
    const runs = await pool(
      identifyPlan(source, selected),
      workers,
      controller.signal,
      async (m) => {
        const start = Date.now()
        const key = prefix + '-' + m.id
        const hit = prefix ? db?.read(key, base.tests) : undefined
        let verdict: Awaited<ReturnType<typeof evaluate>> | undefined = hit
        let targeted = false
        if (!verdict && !py && map && repeats === 1) {
          const files = suites(map, m.file, m.line, base.tests)
          const ids = base.tests.filter((t) =>
            files.some((f) => t.startsWith('/' + f + '::')),
          )
          if (ids.length && ids.length < base.tests.length) {
            const attempt = (mutation: typeof m | null) =>
              inCopy(source, temp, mutation, (cwd) =>
                run(cwd, runner, timeout, controller.signal, files),
              )
            if (
              (await evaluate(() => attempt(null), 1, ids)).status ===
              'survived'
            ) {
              const subset = await evaluate(() => attempt(m), 1, ids)
              if (subset.status === 'killed') {
                verdict = subset
                targeted = true
              }
            }
          }
        }
        verdict ??= await evaluate(
          () => inCopy(source, temp, m, execute),
          repeats,
          base.tests,
        )
        if (
          prefix &&
          !hit &&
          !targeted &&
          ['killed', 'survived'].includes(verdict.status)
        )
          db!.save(key, { failedTests: verdict.failedTests })
        const example =
          verdict.status === 'survived' && !py
            ? witness(readFileSync(join(source, m.file), 'utf8'), m)
            : undefined
        const hint =
          m.hint +
          (example?.args
            ? ' Try (' +
              example.args.join(', ') +
              '). Expected ' +
              example.original +
              ', mutant returned ' +
              example.mutated +
              '. Verify against the specification.'
            : example
              ? ' No difference in ' +
                example.tried +
                ' samples. Equivalence unproven.'
              : '')
        return {
          ...m,
          hint,
          example,
          ...verdict,
          cached: !!hit,
          targeted,
          ms: Date.now() - start,
        }
      },
    )
    const { comparison, results } = compare(runs, history)
    const headline = comparison
      ? [
          'Regressions ' + comparison.regressions,
          'Unmatched survivors ' + comparison.unmatched,
          'Known survivors ' + comparison.known,
          'Fixed ' + comparison.fixed,
          'Previous edits not compared ' + comparison.notCompared,
        ].join(' • ')
      : ''
    const killed = results.filter((m) => m.status === 'killed').length
    const survived = results.filter((m) => m.status === 'survived').length
    const inconclusive = results.length - killed - survived
    const raw = killed + survived ? (100 * killed) / (killed + survived) : null
    const score = raw === null ? null : Number(raw.toFixed(2))
    const summary = {
      schema,
      runner: v.runner,
      comparison,
      files: paths,
      repeats,
      since: v.since ?? null,
      unstable: results.filter((m) => m.status === 'unstable').length,
      tests: base.tests.length,
      available,
      executed: results.length,
      freshRuns: results.filter((r) => !r.cached).length,
      cached: results.filter((r) => r.cached).length,
      targeted: results.filter((r) => r.targeted).length,
      killed,
      survived,
      inconclusive,
      score,
    }
    if (summary.cached && !v.json && !v.sarif)
      console.error('Reused ' + summary.cached + ' cached verdicts')
    const label = score === null ? 'N/A' : score + '%'
    const rows = results.map((m) => ({
      tag: m.status,
      changed:
        m.change === 'regression' ||
        m.change === 'unmatched' ||
        m.change === 'fixed',
      blocked: m.status === 'survived' && m.change !== 'known',
      title:
        (m.change ? m.change.toUpperCase() + ' · ' : '') +
        m.from +
        ' → ' +
        (m.to || 'remove'),
      location: plain(m.file) + ':' + m.line + ':' + m.column,
      detail:
        m.reason ??
        (m.status === 'survived'
          ? (m.previousFailures?.length
              ? 'Previously caught by ' +
                m.previousFailures.map(plain).join(', ') +
                '. '
              : '') + m.hint
          : 'Failed: ' + m.failedTests.map(plain).join(', ')),
      tone: m.status === 'killed' ? ('good' as const) : ('warn' as const),
    }))
    if (v.history)
      db!.save('run-' + Date.now() + '-' + process.pid, { ...summary, results })
    if (v.sarif)
      console.log(
        JSON.stringify({
          version: '2.1.0',
          runs: [
            {
              tool: { driver: { name: 'test-lie-detector' } },
              results: results
                .filter((r) => r.status !== 'killed')
                .map((r) => ({
                  ruleId: r.status,
                  level: r.status === 'survived' ? 'warning' : 'error',
                  message: { text: r.reason ?? r.hint },
                  locations: [
                    {
                      physicalLocation: {
                        artifactLocation: {
                          uri: r.file
                            .replaceAll('\\', '/')
                            .split('/')
                            .map(encodeURIComponent)
                            .join('/'),
                        },
                        region: { startLine: r.line, startColumn: r.column },
                      },
                    },
                  ],
                })),
            },
          ],
        }),
      )
    else if (v.json)
      console.log(JSON.stringify({ ...summary, results }, null, 2))
    else if (v.html)
      console.log(
        page(
          'Mutation report',
          'test-lie-detector / ' + v.runner,
          (headline ? headline + '. ' : '') +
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
          rows.sort(
            (a, b) =>
              Number(b.blocked) - Number(a.blocked) ||
              Number(b.changed) - Number(a.changed),
          ),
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
      if (headline) console.log(headline)
      for (const row of rows) {
        console.log(
          paint(row.tag.padEnd(10), row.tone === 'good' ? 32 : 33),
          row.location,
          row.title,
        )
        console.log('  ' + row.detail)
      }
    }
    if (inconclusive) process.exitCode = 2
    else if (
      (v['fail-on-new-survivor'] && comparison?.newSurvivors) ||
      (survived && v['fail-on-survivor']) ||
      (raw !== null && raw < min)
    )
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
