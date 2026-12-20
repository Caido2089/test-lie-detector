import { classify, type Outcome } from './runner.js'

type Attempt = () => Promise<Outcome>
const same = (a: string[], b: string[]) =>
  a.length === b.length && a.every((name, i) => name === b[i])

export async function baseline(attempt: Attempt, repeats: number) {
  const first = await attempt()
  if (first.state !== 'passed')
    throw Error(
      'Baseline must pass: ' + first.state + ' ' + (first.reason ?? ''),
    )
  for (let i = 1; i < repeats; i++) {
    const next = await attempt()
    if (next.state !== 'passed' || !same(first.tests, next.tests))
      throw Error(
        'Unstable baseline on run ' +
          (i + 1) +
          '. Check test isolation and ordering.',
      )
  }
  return first
}

export async function evaluate(
  attempt: Attempt,
  repeats: number,
  tests: string[],
) {
  let previous: string | undefined
  let failedTests: string[] = []
  for (let i = 0; i < repeats; i++) {
    const result = await attempt()
    const { status, reason } = classify(result, tests)
    if (status === 'error' || status === 'timeout')
      return {
        status,
        attempts: i + 1,
        failedTests: [],
        reason:
          result.state === 'error'
            ? 'Runner failed or returned an invalid report'
            : reason,
      }
    const ids = result.failedTests ?? []
    if (
      previous !== undefined &&
      (previous !== status || !same(failedTests, ids))
    ) {
      return {
        status: 'unstable',
        attempts: i + 1,
        failedTests: [],
        reason: 'The verdict or failing test names changed between runs.',
      }
    }
    previous = status
    failedTests = ids
  }
  return {
    status: previous!,
    attempts: repeats,
    failedTests,
    reason: undefined,
  }
}
