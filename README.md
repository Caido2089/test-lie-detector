# test-lie-detector

[![Tests](https://github.com/Caido2089/test-lie-detector/actions/workflows/test.yml/badge.svg)](https://github.com/Caido2089/test-lie-detector/actions/workflows/test.yml) · [Benchmarks](BENCHMARKS.md) · [Report a problem](https://github.com/Caido2089/test-lie-detector/issues/new/choose)

![Catch a missing boundary case](docs/preview.svg)

**Would a one-character bug get through your tests?** Try controlled edits to JavaScript, TypeScript and Python, see which ones survive Jest, Vitest or unittest, and get an example of a test case to add.

```text
MUTATION REPORT   50%  •  2/2 checked • 1 killed • 1 survived • 0 inconclusive
survived   examples/price.cjs:1:32 >= → >
  Test the exact boundary 100 and neighbours 99 and 101.
killed     examples/price.cjs:1:47 - → +
```

## Run locally

Use Node.js 22.14+ or 24 and npm. Run these commands at the root of the checkout. The package is not published to the npm registry.

```sh
npm ci --ignore-scripts
npm test
npm run demo
```

Tests compile the TypeScript sources. For a build alone, use `npm run build`. Open [demo.html](demo.html) locally to explore a sample report. The HTML has built-in search and filters and makes no requests when loaded.

## Catch new gaps in a pull request

Try `npm run demo:review`. The [reference report](examples/approved.json) was recorded with the extra `exact threshold` test shown below. The checked-in suite omits that case. The CLI identifies the regression on `>= 100`, names the previous failing test and suggests 99, 100 and 101. Open [demo.html](demo.html) locally to filter changes and survivors.

To use your own project, run the following from the same project root on both revisions. Save the reference JSON from a trusted checkout first. After making changes run the second command.

```sh
node dist/cli.js src --runner vitest --limit 40 --json > approved.json
node dist/cli.js src --runner vitest --limit 40 --baseline approved.json --fail-on-new-survivor
```

| Current result | Previous result | Comparison | Incremental gate |
| --- | --- | --- | --- |
| Survived | Killed | Regression | Exit 1 |
| Survived | No confident match or inconclusive | Unmatched | Exit 1 |
| Survived | Survived | Known | Allowed |
| Killed | Survived | Fixed | Allowed |
| Killed | Any other result | Detected | Allowed |
| Timeout, error or unstable | Any | Inconclusive | Exit 2 |

The incremental gate is opt-in. `--fail-on-survivor` still catches every survivor. Exit 2 takes precedence over both gates. A new survivor means a gap in the current sample. Only a **regression** establishes that the same edit previously failed a test.

### Comparing reports safely

Use an unmodified JSON run report from version 0.5 or later, with the same runner, project and relative paths. The reference report is distinct from the unmodified suite that runs before every check. Older reports lack mutation IDs. Regenerate them before comparing. Keep approved reports outside untrusted changes. Test names can contain private data.

Matching uses the relative path, source line without outer whitespace, operator offset and edit. Blank lines above an edit and ordinary indentation changes on unique lines preserve the ID. Repeated lines require the same file content and line number to avoid guessing which occurrence changed. Renames, expression edits and changed duplicate lines can produce unmatched results. The CLI does not infer semantic equivalence or check repository identity.

JSON includes a `comparison` summary and per-edit `change`, `previousStatus` and, for regressions, `previousFailures`. The `notCompared` count covers prior edits outside the current sample, including those omitted by `--limit` or `--since`. They never count as fixed. For test-only changes, run the implementation paths without `--since` to recheck unchanged code.

## Review only the lines that changed

```sh
node dist/cli.js src --since HEAD --list
node dist/cli.js src --since origin/main --repeat 2 --workers 2 --fail-on-survivor --json > mutations.json
```

`--since REV` compares the working tree against a local Git commit. It includes staged, unstaged and untracked non-ignored files under your selected paths. It selects operators on the added or modified lines of the final diff. Pure deletions have no operator to run. To use a merge base, supply its SHA as the revision. CI checkouts must contain the selected commit. Preview with `--list` to handle an empty plan. Running an empty plan returns exit 2.

`--repeat 2` requires two successful baseline runs with the same test identities. Each mutation then needs two matching verdicts and the same failing test names. A disagreement is **unstable**, excluded from the score, and yields exit 2. A timeout or runner error also remains inconclusive. The default is one run. More repetitions can expose intermittent failures but cannot establish full determinism.

The JSON report includes `attempts`, `failedTests` and an unstable count. The CLI and HTML identify the tests that caught each change. Test names can contain parameter values, so review reports before sharing.

## Reproduce the gap

The [price function](examples/price.cjs) discounts orders of 100 or more. The [example tests](examples/price.test.cjs) cover 80 and 120. Changing `>=` to `>` passes both.

```sh
node dist/cli.js examples --list
node dist/cli.js examples --runner jest --workers 2
node dist/cli.js examples --runner vitest --html > results.html
```

Add the following to the example test file and run the CLI again. The score for the two edits should reach 100%. Undo this exercise before running the repository tests, which check the original missing case.

```js
test('exact threshold', () => expect(price(100)).toBe(90))
```

## Python with unittest

Python 3.10+ and Node.js are required for this mode. The Python bridge uses the standard library. Select an interpreter with `TLD_PYTHON` if needed. The default executable is `python` on Windows and `python3` elsewhere.

```sh
cd examples/python
node ../../dist/cli.js . --runner unittest --workers 2
```

The planner uses Python AST locations and tokens without importing the target. It covers basic arithmetic, comparison, boolean operators and literal flags. Use UTF-8 files. The runner discovers `test*.py` from the working directory using unittest, with isolated interpreter mode and bytecode writes disabled. Install requirements in the selected interpreter. Assertion failures count as kills, while errors, unexpected successes and mismatched subtests can make a run inconclusive. Use a separate run for each language.

## Check another project

From the root of a **trusted project** with a local Jest or Vitest installation and an existing runner configuration:

```sh
node /path/to/test-lie-detector/dist/cli.js src/cart.ts src/pricing --list
node /path/to/test-lie-detector/dist/cli.js src --runner jest --limit 25 --workers 2 --timeout 60
node /path/to/test-lie-detector/dist/cli.js src --json --min-score 80 > mutations.json
```

| Option | Default | Effect |
| --- | --- | --- |
| `--runner` | vitest | Use vitest, jest or unittest |
| `--baseline` | none | Compare to a trusted JSON run report (up to 32 MiB) |
| `--fail-on-new-survivor` | off | Fail on regressions and unmatched survivors |
| `--since` | all | Limit to changed lines against a Git revision |
| `--repeat` | 1 | Verify each result 1–5 times |
| `--limit` | 10 | Schedule 1–500 edits, rotating through sorted files |
| `--workers` | 1 | Run up to 8 test processes in parallel |
| `--timeout` | 30 | Allow 1–3600 seconds per runner invocation |
| `--list` | off | Preview locations without running tests |
| `--json`, `--html` | terminal | Choose one. List mode supports JSON only in addition to terminal output |
| `--min-score` | 0 | Fail below this integer percentage using the unrounded score |
| `--fail-on-survivor` | off | Fail if any executed edit survives |

## How to read a run

1. **Discovery** walks files and directories within the current root. It skips common test, config, declaration and generated files. The TypeScript parser finds comparisons, logical, arithmetic and bitwise operators, boolean literals and negation. See [the mutation rules](src/mutations.ts).
2. **Baseline** runs the unmodified suite. At least one test must execute and the runner must report success.
3. **Isolated edits** each use a fresh working copy of the snapshot. Results retain plan order, even with multiple workers. Each edit runs the whole suite.
4. **Classification** compares the executed test names and paths to the baseline. A failed assertion counts as killed. A passing run counts as survived. Changed test identities, missing reports, setup failures and timeouts are inconclusive.

Score = 100 × killed / (killed + survived). No conclusive runs means a null score. Only scheduled changes count. Exit 2 indicates setup trouble or inconclusive results and takes precedence over exit 1 for a failed threshold. Exit 0 means the configured checks passed. JSON includes per-edit coordinates, elapsed milliseconds, status and a suggested test strategy. Set `NO_COLOR=1` for plain text.

## Practical limits

Run only trusted code. Tests inherit your permissions, environment and installed dependencies. Copies isolate source edits, while external services, ports, caches and databases can still be shared. Keep one worker for suites with shared state. Budget disk space for a snapshot and one copy per active worker. A forced process termination can leave a `tmp-lie-check-*` directory.

Symlinks, Git metadata, environment files, node_modules and common build output are excluded from copies. Dependencies resolve from the parent. Projects requiring generated output, workspaces or absolute source paths may need changes. The tool does not verify coverage, perform type checking of each edit, detect equivalent changes or eliminate flaky tests. Treat the score as a guide for the selected sample.

## Find the missing case

```sh
node dist/cli.js examples/price.cjs --workers auto --cache --history
node dist/cli.js examples/price.cjs --sarif > report.sarif
npm run watch
```

At 100 the sample price is 90 and the changed function returns 100. Verify the specification before adding an assertion. The bounded interpreter handles a subset of synchronous JS/TS expressions with up to two numeric inputs, without evaluating arbitrary source. Samples with equal results leave the score unchanged. Unsupported expressions get the standard hints.

- `--history` writes JSON reports under `.tld/run-*.json`. Keep that directory private and out of version control.
- `--cache` reuses determinate full-suite results after a fresh baseline. Keys include the snapshot, environment, runner path, test identities and timeout. Use only in trusted deterministic projects. Clear .tld cache entries after changing installed dependencies, Python or external state. Omit the option for CI. Repeats bypass reuse. JSON separates freshRuns and cached within executed.
- `--coverage-map map.json` accepts e.g. `{"src/price.ts":{"12":["tests/price.test.ts"]}}`. Suite names must match the initial baseline. A passing subset baseline and a failing mutant with the same test IDs can establish a kill. Otherwise the full suite runs. Use independent tests. Python and repeated runs always use the full suite.
- Watch mode reads the CLI argument array in [tld.config.json](tld.config.json) on each run. It queues one rerun while a check is active.
- For VS Code development, launch `code --extensionDevelopmentPath="$PWD/editor" .` from this checkout. Run **Mutation Report: Review Survivors** and choose the project root and a JSON report. The extension adds warnings to Problems without running project code.

[Static checks on 34 pinned source samples](VALIDATION.md) · [Composite action](action.yml)

After checkout and installing the target project’s Vitest dependencies, use the action on a trusted runner. Pin a reviewed commit in production. The action runs project tests and fails on survivors.

```yaml
- uses: Caido2089/test-lie-detector@main
  with:
    target: src
```

## Install from a local archive

Download the CLI artifact from a successful GitHub Actions run and extract the ZIP, or run `npm pack` after installing the development dependencies. In another project run `npm install --save-dev ./path/to/test-lie-detector-0.6.0.tgz` and use `npx --no-install test-lie-detector --help`. The archive contains the compiled CLI. No global installation is needed.

## Contributing

Run `npm test` before submitting a change. Include a small regression fixture, the expected CLI status and any report changes. The workflow in [.github/workflows/test.yml](.github/workflows/test.yml) runs on Windows, macOS and Linux with read-only repository permissions. Keep credentials, private paths and real customer data out of examples and issue reports.

Version 0.6.0.

## License

The project's own code is available under the [PolyForm Noncommercial License 1.0.0](LICENSE).
You may use, modify and distribute it for noncommercial purposes under those terms.
Commercial use outside the license requires separate permission from the rights holder.
Third-party components retain their own licenses.
