import { python, bridge } from './python.js'
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export type Outcome = {
  state: 'passed' | 'failed' | 'timeout' | 'error'
  tests: string[]
  failedTests?: string[]
  reason?: string
}
function error(reason: string): Outcome {
  return { state: 'error', tests: [], reason }
}
export function interpret(
  data: any,
  code: number | null,
  cwd: string,
): Outcome {
  if (!Array.isArray(data?.testResults)) return error('Invalid test report')
  const tests: string[] = []
  const failedTests: string[] = []
  for (const suite of data.testResults) {
    if (!Array.isArray(suite?.assertionResults) || suite.testExecError)
      return error('Suite setup or execution failed')
    const file = String(suite.name)
      .replaceAll('\\', '/')
      .replace(cwd.replaceAll('\\', '/'), '')
    for (const test of suite.assertionResults) {
      if (test.status === 'passed' || test.status === 'failed') {
        tests.push(file + '::' + test.fullName)
        if (test.status === 'failed')
          failedTests.push(file + '::' + test.fullName)
      }
    }
  }
  const failed = failedTests.length
  tests.sort()
  if (!tests.length) return error('No executed tests in report')
  if (
    code === 0 &&
    data.success &&
    failed === 0 &&
    data.numPassedTests === tests.length
  )
    return { state: 'passed', tests }
  if (
    code === 1 &&
    !data.success &&
    failed > 0 &&
    data.numFailedTests === failed
  )
    return { state: 'failed', tests, failedTests: failedTests.sort() }
  return error('Unexpected exit status or suite failure')
}
export function classify(r: Outcome, baseline: string[]) {
  if (r.state === 'timeout' || r.state === 'error')
    return { status: r.state, reason: r.reason }
  if (
    r.tests.length !== baseline.length ||
    baseline.some((t, i) => t !== r.tests[i])
  )
    return { status: 'error', reason: 'The executed test set changed' }
  return {
    status: r.state === 'failed' ? 'killed' : 'survived',
    reason: undefined,
  }
}
export function run(
  cwd: string,
  runner: string,
  timeout: number,
  signal: AbortSignal,
  suites: string[] = [],
) {
  return new Promise<Outcome>((resolve) => {
    const report = join(cwd, '..', 'result.json')
    const flags = runner.endsWith('jest.js')
      ? ['--runInBand', '--no-cache', '--json']
      : ['run', '--reporter=json', '--no-file-parallelism']
    const win = process.platform === 'win32'
    const child = spawn(
      runner === 'unittest' ? python : process.execPath,
      runner === 'unittest'
        ? ['-I', '-B', bridge, 'run', report]
        : [
            runner,
            ...flags,
            '--outputFile=' + report,
            ...(suites.length && runner.endsWith('jest.js')
              ? ['--runTestsByPath']
              : []),
            ...suites,
          ],
      {
        cwd,
        env: { ...process.env, CI: 'true', PWD: cwd },
        windowsHide: true,
        detached: !win,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )
    let timedOut = false
    const stop = () => {
      if (!child.pid || child.exitCode !== null || child.signalCode !== null)
        return
      if (win) {
        const result = spawnSync(
          join(
            process.env.SystemRoot || 'C:\\Windows',
            'System32',
            'taskkill.exe',
          ),
          ['/pid', String(child.pid), '/T', '/F'],
          { windowsHide: true, timeout: 5000 },
        )
        if (result.status !== 0) child.kill('SIGKILL')
      } else {
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {
          child.kill('SIGKILL')
        }
      }
      child.stdout.destroy()
      child.stderr.destroy()
    }
    const timer = setTimeout(() => {
      timedOut = true
      stop()
    }, timeout * 1000)
    signal.addEventListener('abort', stop, { once: true })
    if (signal.aborted) stop()
    let tail = ''
    for (const stream of [child.stdout, child.stderr])
      stream.on('data', (buf) => {
        tail = (tail + buf).slice(-500)
      })
    child.on('error', (e) => {
      tail = e.message
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      if (timedOut)
        return resolve({
          state: 'timeout',
          tests: [],
          reason: 'Exceeded ' + timeout + 's',
        })
      if (signal.aborted) return resolve(error('Interrupted'))
      try {
        resolve(interpret(JSON.parse(readFileSync(report, 'utf8')), code, cwd))
      } catch {
        resolve(error('Missing or invalid runner output. ' + tail))
      }
    })
  })
}
