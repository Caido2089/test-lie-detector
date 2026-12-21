import { createHash } from 'node:crypto'
import {
  readFileSync,
  readdirSync,
  existsSync,
  mkdirSync,
  writeFileSync,
  renameSync,
  lstatSync,
} from 'node:fs'
import { join } from 'node:path'
import { availableParallelism, freemem } from 'node:os'
export const parallelism = () =>
  Math.max(
    1,
    Math.min(8, availableParallelism() - 1, Math.floor(freemem() / 1024 ** 3)),
  )
export function fingerprint(root: string, settings: unknown) {
  const hash = createHash('sha256')
  hash.update(
    JSON.stringify([
      '0.6.0',
      process.version,
      process.platform,
      process.arch,
      settings,
      Object.entries(process.env).sort(),
    ]),
  )
  function walk(dir: string) {
    for (const e of readdirSync(join(root, dir), { withFileTypes: true }).sort(
      (a, b) => (a.name < b.name ? -1 : 1),
    )) {
      const path = join(dir, e.name)
      if (e.isDirectory()) walk(path)
      else if (e.isFile()) {
        const data = readFileSync(join(root, path))
        hash.update(JSON.stringify([path, data.length])).update(data)
      }
    }
  }
  walk('')
  return hash.digest('hex')
}
export function storage() {
  const dir = '.tld'
  if (!existsSync(dir)) mkdirSync(dir)
  if (lstatSync(dir).isSymbolicLink())
    throw Error('Expected local .tld directory')
  return {
    read(key: string, tests: string[]) {
      try {
        const obj = JSON.parse(readFileSync(join(dir, key + '.json'), 'utf8'))
        if (
          !Array.isArray(obj.failedTests) ||
          !obj.failedTests.every(
            (id: unknown) => typeof id === 'string' && tests.includes(id),
          )
        )
          return
        const failedTests: string[] = obj.failedTests
        return {
          status: failedTests.length ? 'killed' : 'survived',
          failedTests,
          attempts: 0,
          reason: undefined,
        }
      } catch {
        return
      }
    },
    save(key: string, value: unknown) {
      const file = join(dir, key + '.json'),
        tmp = file + '.' + process.pid + '.tmp'
      writeFileSync(tmp, JSON.stringify(value), { flag: 'wx' })
      renameSync(tmp, file)
    },
  }
}
export function suites(
  map: unknown,
  file: string,
  line: number,
  tests: string[],
) {
  const names = (map as any)?.[file.replaceAll('\\', '/')]?.[line]
  if (
    !Array.isArray(names) ||
    !names.length ||
    !names.every(
      (n) =>
        typeof n === 'string' &&
        /^[\w][\w./-]*$/.test(n) &&
        !n.includes('..') &&
        tests.some((t) => t.startsWith('/' + n + '::')),
    )
  )
    return []
  return [...new Set<string>(names)]
}
