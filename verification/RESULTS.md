# Verification results — graph visualizer (round 3)

Date: 2026-12-11 (Asia/Shanghai)
Workspace: `effector` repository checkout, all changes uncommitted.
No commit, no staged content: new files are registered with `git add -N` so that a plain
`git diff` shows the complete change set.

Environment:

- Node.js v24.22.1, npm 11.19.1
- Jest 30.5.1 (repository config `jest.config.js`)
- ESLint 9.39.5 (repository config; `examples/**` is ignored by it)
- esbuild 0.28.2 (resolved from the repository root `node_modules`)
- Playwright 1.49.1, Chromium 131.0.6778.33 (`~/.cache/ms-playwright`, npx cache)

Raw logs: `verification/evidence/`. Browser artifacts: `verification/artifacts/`.
Screenshots: `verification/screenshots/`.
Reviewer summary with the key excerpts: [`EVIDENCE.md`](../EVIDENCE.md) at the repository root.

## Reproduce

One command (all steps below, raw output into `verification/evidence/`):

```bash
bash verification/run-all.sh
```

`SKIP_HEAVY=1 bash verification/run-all.sh` skips the full Jest suite and the
repository build. Individual commands are listed per step below; every command was
run from the repository root unless stated otherwise.

The review channel truncates long diffs. `0REVIEW/` sorts before every other path
and contains byte-identical copies (`.txt` suffix) of the core sources, the browser
assertions, a core capture/onNode test and the raw V1–V8 logs, so they stay inside
the visible part; see [`0REVIEW/00-INDEX.txt`](../0REVIEW/00-INDEX.txt). The copies
are refreshed by the `review-bundle` step of `run-all.sh`.

## V1 — targeted Jest (effector project)

```bash
npx jest --config=jest.config.js --selectProjects effector \
  --testPathPatterns='(inspect-graph-onnode|graph-visualizer)' --runInBand --verbose \
  --reporters=default
```

Output excerpt (per-test timings and the npm config notice elided; the full raw
output is `verification/evidence/v1-jest-targeted.log`):

```text
PASS effector src/effector/__tests__/inspect-graph-onnode.test.ts
  inspectGraph onNode
    ✓ is opt-in and reports actual unit nodes until unsubscribed
    ✓ does not report synthetic region declarations as nodes
    ✓ declaration subscription works without onNode
  captureGraph
    ✓ reads real relationships from live kernel nodes
    ✓ reads relationships added after unit declarations
    ✓ cleared links disappear from later snapshots
    ✓ does not replay units created before the capture
    ✓ dispose releases capture and is idempotent

PASS effector src/effector/__tests__/graph-visualizer.test.ts
  graph projection
    ✓ unitGraph keeps propagation through maps and forward
    ✓ layoutGraph keeps cycles in one column and terminates
  mountGraph
    ✓ renders real units, colors kinds, zooms and cleans up
    ✓ limits rendered nodes but searches the full capture

Test Suites: 2 passed, 2 total
Tests:       12 passed, 12 total
# exit: 0
```

These tests use real `createEvent` / `createStore` / `createEffect` / `sample` and
compare the captured graph with `(unit as any).graphite` and live `node.next` /
`node.family` data.

## V2 — full Jest suite

```bash
npx jest --config=jest.config.js --runInBand
```

Output excerpt (`verification/evidence/v2-jest-full.log`):

```text
Test Suites: 175 passed, 175 total
Tests:       2 skipped, 2792 passed, 2794 total
Snapshots:   2291 passed, 2291 total
Time:        90.779 s, estimated 92 s
Ran all test suites in 7 projects.
# exit: 0
```

Covers the `effector`, `babel`, `react`, `solid`, `vue`, `forest` and `types`
projects of the repository, including the new graph visualizer tests.

## V3 — public type tests (types project)

```bash
npx jest --config=jest.config.js --selectProjects types \
  --testPathPatterns=inspect --runInBand --verbose --reporters=default
```

Output excerpt (timings elided; full raw output in
`verification/evidence/v3-jest-types.log`):

```text
PASS types src/types/__tests__/effector/inspect.test.ts
  inspect graph typings
    ✓ onNode receives Node with array family fields
    ✓ effector/inspector exposes graph capture and view types

Test Suites: 1 passed, 1 total
Tests:       2 passed, 2 total
Snapshots:   2 passed, 2 total
# exit: 0
```

## V4 — ESLint

```bash
npx eslint src/effector/inspect.ts src/inspector \
  src/effector/__tests__/inspect-graph-onnode.test.ts \
  src/effector/__tests__/graph-visualizer.test.ts
```

Output excerpt (`verification/evidence/v4-eslint.log`):

```text
✖ 8 problems (0 errors, 8 warnings)
# exit: 0
```

All 8 warnings are the repository parser's `no-unused-vars` false positives for
type-only imports (the same pattern exists in `src/effector/inspect.ts` before this
change); the full per-file list is in the log. There are no errors.

## V5 — repository build

```bash
npm run build
```

Output excerpt (`verification/evidence/v5-build.log`):

```text
 DONE   forest  task complete
 DONE   effector-vue  task complete
 DONE   effector-react  task complete
 DONE   effector-solid  task complete
 DONE   effector  task complete
 DONE   build complete  all tasks finished successfully
# exit: 0
```

The build still rewrites `packages/forest/package.json` (peer dependency version);
the script detected this, restored that single file, and logged both actions in
`v5-build.log`. No other tracked file was touched by the build.

Built artifacts under `npm/effector/` (verified by V6 pack list):

```text
inspect.d.ts  2.5kB   inspect.js  1.6kB   inspect.mjs  1.6kB
inspector.d.ts 701B   inspector.js 8.0kB  inspector.mjs 7.9kB
```

## V6 — npm pack and consumer load

```bash
(cd npm/effector && npm pack --dry-run)
# copy npm/effector into a temporary node_modules, then:
node -e "require('effector/inspector'); require('effector/inspect')"
```

Output excerpt (`verification/evidence/v6-pack.log`, `v6-consumer.log`):

```text
npm notice 2.5kB inspect.d.ts
npm notice 1.6kB inspect.js
npm notice 1.6kB inspect.mjs
npm notice 701B inspector.d.ts
npm notice 8.0kB inspector.js
npm notice 7.9kB inspector.mjs
npm notice package size: 426.1 kB
npm notice total files: 34
# exit: 0

inspector exports: captureGraph,layoutGraph,mountGraph,unitGraph
mountGraph: function
inspectGraph: function
# exit: 0
```

## V7 — example build and static server

```bash
cd examples/graph-visualizer && node build.cjs
PORT=8875 node serve.cjs   # background
curl -D - http://127.0.0.1:8875/
curl -D - http://127.0.0.1:8875/dist/demo.js
curl -o /dev/null -w '%{http_code}' 'http://127.0.0.1:8875/..%2f..%2fREADME.md'
```

Output excerpt (`verification/evidence/v7-example-build.log`, `v7-http.log`):

```text
  dist/demo.js       76.9kb
  dist/demo.js.map  157.3kb
⚡ Done in 46ms
# exit: 0

# server pid: 282583, ready: yes
== GET / ==
HTTP/1.1 200 OK
Content-Type: text/html; charset=utf-8

== GET /dist/demo.js ==
Content-Type: text/javascript; charset=utf-8

# statuses: root=200 demo.js=200 traversal=403 missing=404
# exit: 0
```

## V8 — browser assertions (`npm run verify`)

```bash
cd examples/graph-visualizer && npm run verify
```

Output excerpt (npm banner and the trailing screenshots/artifacts path lines
elided; full raw output is `verification/evidence/v8-browser.log`):

```text
BROWSER: Chromium 131.0.6778.33 (playwright), viewport 1440x1200, url http://127.0.0.1:8876/
PASS B1 page loads: title="Effector graph visualizer", heading="Effector graph"
PASS B2 node kinds render: total=22, store=6, event=15, effect=1, kind fills match=true
PASS B3 cards show real units: stores contain $count/$doubled, events contain increment/reset, effects contain saveCount
PASS B4 propagation arrows: solid arrows=22, next edges=22, next edges solid=true
PASS B5 legend explains kinds and edges: legend="Green: store · Blue: event · Orange: effect. Solid arrows: updates; dashed arrows: ownership; dotted arrows: links."
PASS B6 unit view hides internal nodes: sample cards in unit view=0
PASS B7 rendered nodes match runtime snapshot: cards=22, runtime unit nodes=22, ids match=true, labels match=true
PASS B8 rendered relationships match runtime unitGraph: arrows=22, runtime next edges=22, id pairs match=true, titles match=true
PASS B9 Increment drives the real store: #state="count: 1 · doubled: 2"
PASS B10 Reset drives the real store: #state="count: 0 · doubled: 0"
PASS B11 internal view and ownership edges: sample cards visible, owner paths=67, link paths=67, dash mapping match=true
PASS B12 render cap and status: cards=250, status="250 of 1243 nodes · 260 visible relationships · limited to 250: search to focus the graph"
PASS B13 search across the render cap: svg contains "$extra-299" and the cap notice is gone
PASS B14 dispose tears down the view: #graph children=0, status="visualizer and capture disposed"
PASS B15 no browser errors: console errors=0, page errors=0
BROWSER CHECKS: 15 passed, 0 failed
# exit: 0
```

B7/B8 are the runtime/UI consistency assertions: inside the page, the script reads
`window.__effectorGraphDemo` (demo-only hook), takes `capture.snapshot()` and
`unitGraph(snapshot)`, and compares the resulting nodes with the rendered SVG DOM.
B8 compares `(sourceId, targetId)` pairs for `next` edges (plus their titles) as
multisets, so same-named nodes cannot mask a wrong connection; B2/B4/B11 also assert
the kind→fill and kind→dasharray mappings (`kind fills match=true`,
`next edges solid=true`, `dash mapping match=true`). A mismatch fails the run.

Artifacts written by this step:

- `verification/artifacts/graph-runtime.json` — live snapshot: 43 nodes / 176 edges,
  unit projection 22 nodes / 22 `next` edges.
- `verification/artifacts/dom-summary.json` — rendered cards (`kind`, `label`, `fill`)
  and edges (`kind`, `source`, `target`, `title`, `dasharray`), legend and status text.
- `verification/artifacts/dom-summary-full.json` — internal view: node counts by kind,
  owner edges = 67 (dashed `8 5`), link edges = 67 (dotted `2 4`), sample titles.
- `verification/artifacts/graph-units.html` — the graph panel serialized from the
  live page (self-contained static rendering, openable in a browser).
- `verification/artifacts/browser-checks.json` — all 15 checks, browser version,
  viewport, URL and artifact paths.

Screenshots: `verification/screenshots/graph-visualizer-units.png` (default unit
view) and `graph-visualizer-full.png` (internal nodes + ownership/link edges).

## V9 — change-set manifest

```bash
git status --short
git diff --stat
git diff --cached --stat
git ls-files --others --exclude-standard
```

Summary of the raw logs (`verification/evidence/v9-git-*.log`; each log is quoted in
full in its file):

```text
# git status --short: 66 entries = 55 ' A' (intent-to-add) + 11 ' M'
# git diff --stat: 66 files changed, 7298 insertions(+), 11 deletions(-)
# git diff --cached --stat: (empty, only the 4 header/exit lines)
# git ls-files --others --exclude-standard: (empty)
# exit: 0
```

All new files are intent-to-add, so a plain `git diff` — the view a review
consumes — contains the complete content of sources, tests, configs, evidence logs
and artifacts. There is no staged diff and no commit.

V9 uses `run_step_stable` in `run-all.sh`: each log is assembled in a temporary
file and moved into place, so `git diff --stat` sees the evidence files' complete
previous content and repeated runs report stable sizes for them.

## Acceptance mapping

| Criterion | Evidence |
| --- | --- |
| a1 store/event/relationship visualization | `src/inspector/*`, `effector/inspector` entry, example; V1; V8 B2–B4/B11 |
| a2 data from the real runtime | V1 (`is opt-in…`, `reads real relationships from live kernel nodes`, `cleared links…`); V8 B7/B8 runtime↔DOM comparison; `graph-runtime.json` (43 nodes / 176 edges) |
| a3 distinguish kinds and relations | V8 B2–B5/B11; `dom-summary*.json` (fills `#dff3e8`/`#e3ecff`/`#ffe6c7`, 22 solid, 67 dashed, 67 dotted); `graph-units.html`; screenshots |
| a4 runs in a browser | V7 (build + HTTP 200/200/403/404); V8 (Chromium 131, 15/15, 0 errors); `graph-units.html`; screenshots |
| a5 repository toolchain | V1 (effector project), V2 (175/175 suites), V3 (types 2/2), V4 (ESLint exit 0), V5 (rollup build), V6 (npm pack + consumer require) |
| a6 opt-in, defaults unchanged | V1 `declaration subscription works without onNode`, `is opt-in…`; `onNode` optional in `packages/effector/inspect.d.ts`; dispatch guarded by `if (sub.onNode)` |
| a7 documented reproduction | `examples/graph-visualizer/README.md` steps executed as V7/V8; `bash verification/run-all.sh` replay; this file + `EVIDENCE.md` |

## Notes

- Full logs contain a harmless `npm warn Unknown global config "python"` line from
  the environment; it does not affect any step.
- The 8 ESLint warnings are pre-existing type-import false positives of the repo's
  Babel-based parser; the command exits 0.
- `npm run build` rewrites `packages/forest/package.json`; `run-all.sh` restores it
  and logs the action. The file is not part of the change set.
- Browser verification depends on Playwright + Chromium; `verify.cjs` resolves them
  from the local `node_modules`, `PLAYWRIGHT_MODULE`, or the npx cache, and prints
  install instructions if neither is available.
