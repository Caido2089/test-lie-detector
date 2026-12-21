# Benchmark notes

Measured on Windows with Node.js 24.24.0. Each row has one warmup and five timed samples in a single Node process. Times include filesystem reads. Fixture creation, TypeScript compilation and process startup are excluded. Results vary with CPU and filesystem caching.

| Workload | Result | Median | Range |
| --- | --- | ---: | ---: |
| 500 generated TypeScript modules | 10,000 candidates, 500 selected | 680 ms | 661–741 ms |
| npm CLI 11.6.2 lib directory, 110 files | 1,942 candidates, 500 selected | 523 ms | 519–585 ms |

```sh
npm run bench
node scripts/bench.mjs /path/to/npm-11.6.2/package/lib
```

The table measures discovery and planning only. To time actual Vitest execution run `node scripts/suite-bench.mjs` after building. One Windows run took **19.095 seconds** including the baseline, six selected edits across 100 modules and 1,000 tests per run with two workers. All six changes were caught. The fixture has 200 candidates in total. This single sample does not predict speed on a different suite.


## Repeat run with 0.6.0

One Windows run on Node 24, Vitest, two tests and two mutations. The first run took 9.49 s and ran two mutants. The second took 5.15 s and reused both verdicts after running the original suite again. Both scores were 50%. This small sample does not predict speed on a different project.

```sh
node dist/cli.js examples/price.cjs --workers auto --timeout 75 --cache --history --json
```

Run twice from a fresh checkout. Compare freshRuns, cached and score. Changing any included source or test content should invalidate the previous snapshot.
