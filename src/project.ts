import { pythonPlan } from './python.js'
import {
  constants,
  cpSync,
  lstatSync,
  readFileSync,
  readdirSync,
  realpathSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, isAbsolute, join, relative, sep } from 'node:path'
import { mutations, type Mutation } from './mutations.js'

const skip = new Set([
  'node_modules',
  '.git',
  '.tld',
  'coverage',
  'dist',
  'build',
  '.next',
  '.cache',
  '.env',
  '.turbo',
  '.venv',
  'venv',
  '__pycache__',
  '.pytest_cache',
])
const ignored = (s: string) =>
  skip.has(s) || s.startsWith('.env.') || s.startsWith('tmp-lie-check-')
export function discover(root: string, args: string[], py = false) {
  const paths = new Set<string>()
  function visit(path: string) {
    const full = join(root, path)
    const stat = lstatSync(full)
    if (stat.isDirectory()) {
      for (const s of readdirSync(full).sort()) {
        if (
          !ignored(s) &&
          s !== '__tests__' &&
          !lstatSync(join(full, s)).isSymbolicLink()
        )
          visit(join(path, s))
      }
    } else if (
      stat.isFile() &&
      (py
        ? /\.py$/.test(path) && !/^test.*\.py$|_test\.py$/.test(basename(path))
        : /\.[cm]?[jt]sx?$/.test(path) &&
          !/(?:\.d|\.spec|\.test|\.config|\.min)\.[^.]+$/.test(path))
    )
      paths.add(path)
  }
  for (const arg of args) {
    const path = relative(root, realpathSync(arg))
    if (
      isAbsolute(path) ||
      path.split(sep).some((s) => s === '..' || ignored(s))
    )
      throw Error('Outside project or excluded: ' + arg)
    visit(path)
  }
  return [...paths].sort()
}
export function plan(
  root: string,
  paths: string[],
  limit: number,
  py = false,
  changes?: Map<string, [number, number][]>,
) {
  const groups = (
    py
      ? pythonPlan(root, paths)
      : paths.map((path) =>
          mutations(path, readFileSync(join(root, path), 'utf8')),
        )
  )
    .map((group) =>
      changes
        ? group.filter((m) =>
            changes.get(m.file)?.some(([a, b]) => m.line >= a && m.line <= b),
          )
        : group,
    )
    .filter((group) => group.length)
  const available = groups.reduce((n, g) => n + g.length, 0)
  const selected: Mutation[] = []
  for (let i = 0; selected.length < Math.min(limit, available); i++) {
    for (const g of groups) {
      if (g[i]) selected.push(g[i])
      if (selected.length === limit) break
    }
  }
  return { available, selected }
}
export function snapshot(root: string, temp: string) {
  const dest = join(temp, 'snapshot')
  for (const entry of readdirSync(root)) {
    if (!ignored(entry))
      cpSync(join(root, entry), join(dest, entry), {
        recursive: true,
        filter: (p) => !ignored(basename(p)) && !lstatSync(p).isSymbolicLink(),
      })
  }
  return dest
}
export async function inCopy<T>(
  source: string,
  temp: string,
  m: Mutation | null,
  fn: (cwd: string) => Promise<T>,
) {
  const job = mkdtempSync(join(temp, 'job-'))
  const cwd = join(job, 'project')
  try {
    cpSync(source, cwd, { recursive: true, mode: constants.COPYFILE_FICLONE })
    if (m) {
      const target = join(cwd, m.file)
      const text = readFileSync(target, 'utf8')
      // Separate tokens so return!flag stays a return and a+-b cannot become a--b.
      const replacement = m.to ? ' ' + m.to + ' ' : ' '
      writeFileSync(
        target,
        text.slice(0, m.start) + replacement + text.slice(m.end),
      )
    }
    return await fn(cwd)
  } finally {
    rmSync(job, { recursive: true, force: true, maxRetries: 3 })
  }
}
export async function pool<T, U>(
  jobs: T[],
  workers: number,
  signal: AbortSignal,
  fn: (job: T) => Promise<U>,
) {
  let next = 0
  const out: U[] = []
  async function worker() {
    while (next < jobs.length && !signal.aborted) {
      const index = next++
      out[index] = await fn(jobs[index])
    }
  }
  const done = await Promise.allSettled(
    Array.from({ length: Math.min(workers, jobs.length) }, worker),
  )
  for (const r of done) if (r.status === 'rejected') throw r.reason
  if (signal.aborted) throw Error('Interrupted')
  return out
}
