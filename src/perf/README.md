# Performance tests on real devices

Real-device performance budgets for the effector core hot paths, running on
[BrowserStack](https://www.browserstack.com) with the same test runner as the
compatibility suite in [`src/compat`](../compat/README.md).

Every benchmark pairs an effector workload with a plain-JavaScript control
workload measured in the same browser session, and the gate uses the median
workload/control ratio. The ratio largely cancels device-speed differences, but
engine and JIT behavior still vary between browsers, so each device tag keeps
its own budget entry. The suite currently runs on the two real devices listed
below; other devices from the compatibility matrix (including IE 11) are not
part of the perf suite unless added to `perfDevices`.

## Requirements

- Node.js 24 and `yarn install` (see the repository root `README.md`).
- Built artifacts: the runner loads `npm/effector/effector.cjs.js`, so run
  `yarn build` before the tests (CI downloads the build artifact).
- A BrowserStack account with access to the devices below. The project uses the
  [BrowserStack Open Source](https://www.browserstack.com/open-source) program.
- Credentials are read from the environment (the test runner loads a `.env`
  file from the repository root). `.env` is gitignored — never commit real
  credentials:

```
BROWSERSTACK_USERNAME=username
BROWSERSTACK_ACCESS_KEY=key
```

## Usage

```bash
yarn build
yarn browserstack:perf
```

The suite is not part of `yarn test` or `yarn browserstack`; it only runs when
`PERF=true` is set (which `browserstack:perf` does). Without credentials the
runner fails immediately with
`BROWSERSTACK_USERNAME and BROWSERSTACK_ACCESS_KEY env variables must be set`,
and ordinary local tests are unaffected.

To run a single device, select its Jest project (names come from the table
below); the report file and the budget gate then cover only that device:

```bash
PERF=true npx jest --config=jest.config.js --runInBand --selectProjects "perf/iPhone 14"
PERF=true npx jest --config=jest.config.js --runInBand --selectProjects "perf/Samsung Galaxy S23"
```

In CI, the `perf-tests` job in `.github/workflows/tests.yml` runs on `push`
only — there is no `pull_request` trigger, so pull requests (including forks)
never run it. The job needs the `browserstack_username` /
`browserstack_access_key` repository secrets. Without them it fails immediately
with the runner's credentials error above (recorded by the `perf tests fallback`
step), while `common-tests` and every local test command stay unaffected.
Reports are uploaded as the `perf-results-<run_id>` artifact even on failure.

## Devices

Configured in `perfDevices` in [`jest.config.js`](../../jest.config.js). Each
entry has a unique Jest project name and a unique `capabilitiesTag` that keys
its budgets:

| Project                   | Device             | Platform   | Mode       | Budget tag |
| ------------------------- | ------------------ | ---------- | ---------- | ---------- |
| `perf/iPhone 14`          | iPhone 14          | iOS 16     | realMobile | `ios`      |
| `perf/Samsung Galaxy S23` | Samsung Galaxy S23 | Android 13 | realMobile | `android`  |

To add a device, add an entry to `perfDevices` and a matching budget table in
`PERF_BUDGETS` (`src/perf/perfConfig.ts`). An unknown tag fails the test with
an explicit error instead of silently skipping the budget.

## What is measured

The suite runs inside the device page (no network, page reset before each
test). Each scenario runs in five rounds, alternating control/workload order,
and the iteration count is auto-tuned so a single control measurement takes at
least 4 ms (starting at 2048 iterations, capped at 2097152; 1024/524288 for
the array scenario). Workload is warmed up for `min(iterations, 100)` calls
before measurement. Reported values are per-round medians, and the gate uses
the median of the five ratios. The report also keeps every round's
control/workload timing and ratio, so a single long-tail round can be
distinguished from a steady regression.

| Metric         | Workload                                                         | Control                  |
| -------------- | ---------------------------------------------------------------- | ------------------------ |
| `eventStore`   | `createEvent` → `createStore().on` → `.map` → `watch`            | counter + checksum loop  |
| `combine`      | event → store → `.map` → `combine` → `watch`                     | two counters + checksum  |
| `arrayReplace` | event replaces a 4-element array store, `watch` observes changes | rebuild array + checksum |

Integrity checks assert that store states, watcher call counts and control
loop counters match the number of iterations, so dead-code elimination or
skipped updates cannot masquerade as fast runs. Absolute timings
(`controlMedianMs`, `workloadMedianMs`, `usPerOperation`) are reported for
analysis but are not gated.

## Budgets

`PERF_BUDGETS` in [`src/perf/perfConfig.ts`](perfConfig.ts) maps device tags to
ratio upper bounds per metric:

| Tag       | eventStore | combine | arrayReplace |
| --------- | ---------- | ------- | ------------ |
| `ios`     | 500        | 1000    | 350          |
| `android` | 500        | 1000    | 350          |

The initial values are provisional loose upper bounds: ~2x the ratios observed
for the cjs build in a local Node/V8 harness run (eventStore ~223, combine
~500, arrayReplace ~146). They are not calibrated real-device baselines. Until
they are, treat the gate as a gross-regression guard: the ratio removes most of
the device-speed effect, but browser-engine and JIT differences remain, and
absolute timings still depend on the device. Each device keeps an independent
entry so it can be tuned without touching the others. Calibrate from the
reports:

1. Run the suite and read the `ratio` values in `stats/perf/<tag>.json`.
2. Set the budget to roughly `observed median ratio × 1.5–2` per device and
   metric, keeping a margin for slow/thermally throttled runs.
3. Re-run a few times on different days before tightening.

`PERF_RATIO_MULTIPLIER` (positive number, default `1`) scales every budget for
the whole run, e.g. `PERF_RATIO_MULTIPLIER=1.5 yarn browserstack:perf`.
Invalid values fail immediately.

Until budgets are calibrated, a run can collect baseline data without blocking:
`PERF_ENFORCE=false yarn browserstack:perf`. Rows are still evaluated and the
report is still written with `"enforced": false`, but budget failures do not
fail the test. Row sanity checks (positive finite timings, iterations and
rounds) still run and still fail the run, and invalid `PERF_ENFORCE` values
fail immediately. CI keeps enforcement enabled.

## Results

Each run prints one machine-readable record:

```
[perf] {"type":"effector-perf-result","status":"pass","deviceTag":"ios",...}
```

and writes `stats/perf/<deviceTag>.json` (gitignored) with the device (from
BrowserStack capabilities, credentials filtered out), build, multiplier, the
`enforced` flag, per-metric medians and raw `rounds` (control/workload/ratio
per round), effective budget and status, plus the failing rows. On an enforced
failure the test exits non-zero, the BrowserStack session is marked failed,
and the full record is kept in the logs.

In CI (`.github/workflows/tests.yml`, `perf-tests` job) the reports are
uploaded as the `perf-results-<run_id>` artifact.

## Local checks without BrowserStack

Budget evaluation, device-info filtering, report writing and the generated
benchmark source (syntax and integrity bookkeeping against a stub effector)
are covered by unit tests that run locally without credentials or network:

```bash
npx jest --config=jest.config.js --selectProjects perfUtils
```

Real-device measurements themselves require a BrowserStack account; local
results must not be used as a substitute.
