import { execFileSync } from 'node:child_process'
import { sep } from 'node:path'

export function hunks(diff: string) {
  const ranges: [number, number][] = []
  for (const m of diff.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)) {
    const start = Number(m[1]),
      size = Number(m[2] ?? 1)
    if (size > 0) ranges.push([start, start + size - 1])
  }
  return ranges
}
export function changedLines(root: string, ref: string, paths: string[]) {
  if (!ref || ref.startsWith('-')) throw Error('Expected a Git revision')
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  const base = git(
    'rev-parse',
    '--verify',
    '--end-of-options',
    ref + '^{commit}',
  ).trim()
  const prefix = git('rev-parse', '--show-prefix').trim()
  const names = new Set(
    git(
      'diff',
      '--no-ext-diff',
      '--no-textconv',
      '--no-renames',
      '--name-only',
      '-z',
      base,
      '--',
      '.',
    ).split('\0'),
  )
  const fresh = new Set(
    git('ls-files', '--others', '--exclude-standard', '-z', '--', '.').split(
      '\0',
    ),
  )
  const map = new Map<string, [number, number][]>()
  for (const path of paths) {
    const relative = path.split(sep).join('/')
    if (fresh.has(relative)) {
      map.set(path, [[1, Infinity]])
      continue
    }
    if (!names.has(prefix + relative)) continue
    const ranges = hunks(
      git(
        '--literal-pathspecs',
        'diff',
        '--no-ext-diff',
        '--no-textconv',
        '--no-renames',
        '--no-color',
        '--unified=0',
        base,
        '--',
        relative,
      ),
    )
    if (ranges.length) map.set(path, ranges)
  }
  return map
}
