import test from 'node:test'
import assert from 'node:assert/strict'
import { witness } from '../dist/witness.js'
import { mutations } from '../dist/mutations.js'
import { suites } from '../dist/incremental.js'
const probe = (s) => witness(s, mutations('x.ts', s)[0])
test('exact boundary and mutation semantics', () => {
  const w = probe('exports.price = total => total >= 100 ? total - 10 : total')
  assert.deepEqual(w.args, [100])
  assert.equal(w.original, 90)
  assert.equal(w.mutated, 100)
  assert.equal(probe('function f(x:number){return x + 0}').args, undefined)
  assert.equal(probe('x=>unknown(x)+1'), undefined)
  assert.equal(probe('async x=>x>1'), undefined)
})
test('suite hints require a baseline match', () => {
  const select = (n) =>
    suites({ 'a.ts': { 1: [n] } }, 'a.ts', 1, ['/a.test.ts::ok'])
  assert.deepEqual(select('a.test.ts'), ['a.test.ts'])
  for (const n of ['../b', '--help', 'other']) assert.deepEqual(select(n), [])
})
