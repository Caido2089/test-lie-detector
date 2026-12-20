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
