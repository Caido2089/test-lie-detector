import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Mutation } from './mutations.js'

const digest = (text: string) => createHash('sha256').update(text).digest('hex')
export const schema = 'test-lie-detector/1'

export function identify(text: string, items: Mutation[]) {
  const normalized = text.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '')
  const lines = normalized.split('\n')
  const counts = new Map<string, number>()
  for (const line of lines) {
    const key = line.trim()
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  let hash: string | undefined
  return items.map((m) => {
    const line = lines[m.line - 1]
    if (line === undefined) throw Error('Missing source line for ' + m.file)
    const trimmed = line.trim()
    const offset =
      m.column -
      1 -
      (line.length - line.trimStart().length) -
      (m.line === 1 && text.startsWith('\uFEFF') ? 1 : 0)
    const duplicate = counts.get(trimmed)! > 1
    // Repeated lines cannot be matched safely across different file revisions.
    const context = duplicate
      ? [(hash ??= digest(normalized)), m.line]
      : [trimmed]
    return digest(
      JSON.stringify([
        m.file.replaceAll('\\', '/'),
        context,
        offset,
        m.from,
        m.to,
      ]),
    )
  })
}
export function identifyPlan(root: string, items: Mutation[]) {
  const groups = new Map<string, Mutation[]>()
  for (const m of items) {
    if (!groups.has(m.file)) groups.set(m.file, [])
    groups.get(m.file)!.push(m)
  }
  const ids = new Map<Mutation, string>()
  for (const [file, group] of groups) {
    const hashes = identify(readFileSync(join(root, file), 'utf8'), group)
    group.forEach((m, index) => ids.set(m, hashes[index]))
  }
  return items.map((m) => ({ ...m, id: ids.get(m)! }))
}
type Prior = { status: string; failedTests: string[] }
type History = Map<string, Prior>
export function parseReport(data: unknown, runner: string): History {
  const invalid = () => {
    throw Error(
      'Use an unmodified JSON run report from test-lie-detector 0.5 or later',
    )
  }
  if (!data || typeof data !== 'object') return invalid()
  const r = data as Record<string, unknown>
  if (
    r.schema !== schema ||
    !Array.isArray(r.results) ||
    !r.results.length ||
    r.executed !== r.results.length ||
    r.results.length > 500
  )
    return invalid()
  if (r.runner !== runner)
    throw Error('Use the same test runner as the comparison report')
  const history: History = new Map()
  for (const item of r.results) {
    if (
      typeof item?.id !== 'string' ||
      !/^[a-f0-9]{64}$/.test(item.id) ||
      history.has(item.id) ||
      !['survived', 'killed', 'unstable', 'error', 'timeout'].includes(
        item.status,
      ) ||
      !Array.isArray(item.failedTests) ||
      !item.failedTests.every((id: unknown) => typeof id === 'string')
    )
      return invalid()
    history.set(item.id, { status: item.status, failedTests: item.failedTests })
  }
  return history
}
export function readReport(path: string, runner: string) {
  const meta = statSync(path)
  if (!meta.isFile() || meta.size > 32 * 1024 * 1024)
    throw Error('Expected a comparison file up to 32 MiB')
  let data: unknown
  try {
    data = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    throw Error('Invalid comparison JSON')
  }
  return parseReport(data, runner)
}
export function compare<T extends { id: string; status: string }>(
  items: T[],
  history?: History,
) {
  const results = items.map((item) => {
    const prior = history?.get(item.id)
    const change = !history
      ? undefined
      : item.status === 'survived'
        ? prior?.status === 'killed'
          ? 'regression'
          : prior?.status === 'survived'
            ? 'known'
            : 'unmatched'
        : item.status === 'killed'
          ? prior?.status === 'survived'
            ? 'fixed'
            : 'detected'
          : 'inconclusive'
    return {
      ...item,
      change,
      previousStatus: prior?.status,
      previousFailures:
        change === 'regression' ? prior?.failedTests : undefined,
    }
  })
  const count = (label: string) =>
    results.filter((r) => r.change === label).length
  const matched = results.filter((r) => r.previousStatus !== undefined).length
  const comparison = history
    ? {
        regressions: count('regression'),
        unmatched: count('unmatched'),
        known: count('known'),
        fixed: count('fixed'),
        newSurvivors: count('regression') + count('unmatched'),
        matched,
        notCompared: history.size - matched,
      }
    : undefined
  return { comparison, results }
}
