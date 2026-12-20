import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { strict as assert } from 'node:assert'
import { performance } from 'node:perf_hooks'

const root = mkdtempSync(resolve('tmp-lie-check-bench-'))
try {
  mkdirSync(join(root, 'lib'))
  const tests = []
  for (let i = 0; i < 100; i++) {
    writeFileSync(
      join(root, 'lib', 'price' + i + '.cjs'),
      'exports.price=n=>n >= 100 ? n - 10 : n',
    )
    for (let j = 0; j < 10; j++) {
      const n = j * 20
      tests.push(
        "test('item " +
          i +
          ' total ' +
          n +
          "',()=>expect(require('./lib/price" +
          i +
          ".cjs').price(" +
          n +
          ')).toBe(' +
          (n >= 100 ? n - 10 : n) +
          '))',
      )
    }
  }
  writeFileSync(
    join(root, 'package.json'),
    '{"name":"benchmark","private":true}',
  )
  writeFileSync(join(root, 'orders.test.cjs'), tests.join('\n'))
  writeFileSync(
    join(root, 'vitest.config.mjs'),
    "export default {test:{globals:true,include:['orders.test.cjs']}}",
  )
  mkdirSync(join(root, 'node_modules', 'vitest'), { recursive: true })
  writeFileSync(
    join(root, 'node_modules', 'vitest', 'vitest.mjs'),
    "import '../../../node_modules/vitest/vitest.mjs'",
  )
  const start = performance.now()
  const result = JSON.parse(
    execFileSync(
      process.execPath,
      [
        resolve('dist/cli.js'),
        'lib',
        '--limit',
        '6',
        '--workers',
        '2',
        '--json',
      ],
      { encoding: 'utf8', cwd: root, timeout: 180000 },
    ),
  )
  const ms = Math.round(performance.now() - start)
  assert.equal(result.tests, 1000)
  assert.equal(result.available, 200)
  assert.equal(result.killed, 6)
  console.log(
    JSON.stringify({
      ms,
      tests: result.tests,
      killed: result.killed,
      available: result.available,
    }),
  )
} finally {
  rmSync(root, { recursive: true, force: true })
}
