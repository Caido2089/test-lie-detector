import { performance } from 'node:perf_hooks'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { strict as assert } from 'node:assert'
import { plan, discover } from '../dist/project.js'

const synthetic = !process.argv[2]
const root = synthetic
  ? mkdtempSync(join(tmpdir(), 'bench-'))
  : resolve(process.argv[2])
try {
  if (synthetic) {
    for (let i = 0; i < 500; i++)
      writeFileSync(
        join(root, 'module-' + i + '.ts'),
        Array.from(
          { length: 10 },
          (_, k) =>
            'export const price' + k + '=(n:number)=>n >= 100 ? n - 10 : n',
        ).join('\n'),
      )
  }
  function measure() {
    const paths = discover(root, [root])
    const { available, selected } = plan(root, paths, 500)
    if (synthetic) assert.equal(available, 10000)
    return { files: paths.length, available, selected: selected.length }
  }
  const stats = measure()
  const samples = Array.from({ length: 5 }, () => {
    const start = performance.now()
    const next = measure()
    const ms = performance.now() - start
    assert.deepEqual(next, stats)
    return Math.round(ms)
  }).sort((a, b) => a - b)
  console.log(
    JSON.stringify({
      node: process.version,
      platform: process.platform,
      synthetic,
      ...stats,
      medianMs: samples[2],
      samples,
    }),
  )
} finally {
  if (synthetic) rmSync(root, { recursive: true, force: true })
}
