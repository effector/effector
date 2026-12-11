# EVIDENCE — graph visualizer (reviewer summary)

Task: effector issue #91 — browser visualization of stores, events and their relationships.
All changes are uncommitted. This file quotes the raw verification output (Jest test timings occasionally elided);
full logs live in `verification/evidence/`, browser artifacts in `verification/artifacts/`.
Reproduce everything with `bash verification/run-all.sh` (V1–V9, all steps exit 0).
If the diff is truncated before `src/` or `verification/`, read `0REVIEW/00-INDEX.txt`:
it sorts first and holds byte-identical copies of the core sources, the browser
assertions, a core capture/onNode test and the raw logs.

## Acceptance matrix

| # | Verdict | Direct evidence |
| --- | --- | --- |
| a1 | pass | `src/inspector/{graph,view,index}.ts`, `effector/inspector` entry, `examples/graph-visualizer`; V1 + V8 B2–B4/B11 |
| a2 | pass | V1 real-runtime test names; V8 B7/B8 compare the DOM with `captureGraph()`/`unitGraph()`; `graph-runtime.json` holds 43 kernel nodes / 176 edges |
| a3 | pass | V8 B2/B4/B5/B11; card/edge tables extracted from the rendered DOM below; `graph-units.html` |
| a4 | pass | V8: Chromium 131.0.6778.33, 15/15 checks, 0 console errors; V7 HTTP 200/200/403/404; screenshots |
| a5 | pass | V1–V6 raw logs: Jest 175/175 suites, types 2/2, ESLint exit 0, build DONE, npm pack + consumer require |
| a6 | pass | V1 `✓ is opt-in…` and `✓ declaration subscription works without onNode`; `onNode` stays optional |
| a7 | pass | README steps executed as V7/V8; one-command replay via `verification/run-all.sh` |

## a2 — the view is built from the real runtime graph

V1 (`verification/evidence/v1-jest-targeted.log`), test list with per-test timings
elided:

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
```

V8 in-browser comparison — the UI nodes/edges are compared with the same live capture:

```text
PASS B7 rendered nodes match runtime snapshot: cards=22, runtime unit nodes=22, ids match=true, labels match=true
PASS B8 rendered relationships match runtime unitGraph: arrows=22, runtime next edges=22, id pairs match=true, titles match=true
PASS B9 Increment drives the real store: #state="count: 1 · doubled: 2"
PASS B12 render cap and status: cards=250, status="250 of 1243 nodes · 260 visible relationships · limited to 250: search to focus the graph"
```

`verification/artifacts/graph-runtime.json` (produced inside the Chromium page):
`snapshot` = 43 nodes / 176 edges with kinds `combine, crosslink, effect, event, filterMap, map, on, sample, store, watch`;
`units` projection = 22 nodes / 22 `next` edges. Sample kernel nodes:
`{"id":"2","name":"increment","kind":"event"}`, `{"id":"5","name":"$count","kind":"store"}`,
`{"id":"11","name":"$doubled","kind":"store"}`, `{"id":"18","name":"saveCount","kind":"effect"}` (each node also carries `"unit": true`).

## a3 — kinds and relationships are visible

Extracted from the rendered DOM (`verification/artifacts/dom-summary.json`, default view):

| kind | cards | card fill | sample labels |
| --- | --- | --- | --- |
| store | 6 | `#dff3e8` | `$count`, `$doubled`, `combine($count, $double…` |
| event | 15 | `#e3ecff` | `increment`, `reset`, `updates` |
| effect | 1 | `#ffe6c7` | `saveCount` |

22 solid arrows; sample titles: `next: increment → $count`, `next: increment → saveCount`,
`next: $count → $doubled`. Legend text, verbatim:
`Green: store · Blue: event · Orange: effect. Solid arrows: updates; dashed arrows: ownership; dotted arrows: links.`

The mappings are asserted mechanically, not just described: B2 reports
`kind fills match=true`, B4 `next edges=22, next edges solid=true`, B11
`dash mapping match=true`, and B8 compares `(sourceId, targetId)` pairs (plus titles)
between the DOM and `unitGraph`. `dom-summary.json` edges carry `kind`, `source`,
`target`, `title` and `dasharray`, so the same relations can be reviewed by ID.

Internal view (`verification/artifacts/dom-summary-full.json`): nodes by kind
`{"event":15,"store":6,"effect":1,"on":6,"sample":1,"map":5,"combine":2,"watch":4,"crosslink":1,"filterMap":2}`;
dashed owner edges = 67, dotted link edges = 67; samples `owner: $count → updates`, `link: increment → on`.
`verification/artifacts/graph-units.html` is the graph panel serialized from the live browser page.

## a4 — runs in a real browser

```text
BROWSER: Chromium 131.0.6778.33 (playwright), viewport 1440x1200, url http://127.0.0.1:8876/
PASS B1 page loads: title="Effector graph visualizer", heading="Effector graph"
… (B2–B14 in verification/evidence/v8-browser.log)
PASS B15 no browser errors: console errors=0, page errors=0
BROWSER CHECKS: 15 passed, 0 failed
```

V7 static server (`verification/evidence/v7-http.log`): `# statuses: root=200 demo.js=200 traversal=403 missing=404`.
Screenshots: `verification/screenshots/graph-visualizer-{units,full}.png`.

## a5 — repository toolchain (raw logs)

- V2 full Jest: `Test Suites: 175 passed, 175 total` / `Tests: 2 skipped, 2792 passed, 2794 total` / `# exit: 0`
- V3 types: `✓ onNode receives Node with array family fields` / `✓ effector/inspector exposes graph capture and view types` / `Tests: 2 passed` / exit 0
- V4 ESLint: `✖ 8 problems (0 errors, 8 warnings)` / `# exit: 0` (all 8 are the repository parser's type-import `no-unused-vars` false positives, listed verbatim in the log)
- V5 build: `DONE build complete all tasks finished successfully`; the build's incidental rewrite of `packages/forest/package.json` was restored (logged in `v5-build.log`)
- V6 `npm pack --dry-run`: 34 files, includes `inspector.d.ts 701B`, `inspector.js 8.0kB`, `inspector.mjs 7.9kB`;
  consumer `require` in a clean `node_modules`:

```text
inspector exports: captureGraph,layoutGraph,mountGraph,unitGraph
mountGraph: function
inspectGraph: function
```

## a6 — opt-in, unchanged default behavior

V1: `✓ declaration subscription works without onNode`, `✓ is opt-in and reports actual unit nodes until unsubscribed`.
`packages/effector/inspect.d.ts` declares `onNode?: (node: Node) => void`;
`src/effector/inspect.ts` dispatches only through `if (sub.onNode) sub.onNode(node)`.

## a7 — documented reproduction

`examples/graph-visualizer/README.md` (install → build → start → verify) was executed as V7/V8;
the whole sequence is `bash verification/run-all.sh`. `verification/RESULTS.md` maps every step to
its raw log and artifact.

## Artifact index

- `verification/evidence/v1-jest-targeted.log`, `v2-jest-full.log`, `v3-jest-types.log`, `v4-eslint.log`
- `verification/evidence/v5-build.log`, `v6-pack.log`, `v6-consumer.log`, `v7-example-build.log`
- `verification/evidence/v7-http.log`, `v8-browser.log`, `v9-git-*.log`
- `verification/artifacts/graph-runtime.json`, `dom-summary.json`, `dom-summary-full.json`,
  `graph-units.html`, `browser-checks.json`
- `verification/screenshots/graph-visualizer-units.png`, `graph-visualizer-full.png`
