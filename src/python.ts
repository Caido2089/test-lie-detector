import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import type { Mutation } from './mutations.js'

export const python =
  process.env.TLD_PYTHON ||
  (process.platform === 'win32' ? 'python' : 'python3')
export const bridge = fileURLToPath(
  new URL('../python/bridge.py', import.meta.url),
)
export function pythonPlan(root: string, paths: string[]): Mutation[][] {
  const r = spawnSync(python, ['-I', '-B', bridge, 'plan'], {
    cwd: root,
    windowsHide: true,
    encoding: 'utf8',
    input: JSON.stringify(paths),
    timeout: 60000,
    maxBuffer: 64 * 1024 * 1024,
  })
  if (r.status !== 0)
    throw Error(
      'Python planning failed. Check TLD_PYTHON and source syntax. ' +
        (r.error?.message ?? r.stderr.slice(-400)),
    )
  return JSON.parse(r.stdout)
}
