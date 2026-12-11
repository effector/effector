# Effector graph visualizer

A browser demo that visualizes the live effector graph: stores, events, effects, and the relationships between them. It uses the real runtime nodes from this repository, not a hand-written graph.

## Requirements

- Node.js 18 or newer
- This repository (the example aliases `effector`, `effector/inspect` and `effector/inspector` to sources during bundling)
- No React or other UI framework is required

## Run it

```bash
cd examples/graph-visualizer
npm install
npm run build
npm start
```

Open `http://127.0.0.1:8875`.

`npm run build` bundles `demo.ts` with esbuild into `dist/demo.js`. `npm start` serves this directory on `127.0.0.1` only; it is a small static server with a path traversal guard.

When the example is used inside the effector repository, `esbuild` resolves from the repository root `node_modules`, so a separate `npm install` in this directory is optional. In a fresh checkout run `npm install` first.

## Automated check (optional)

After `npm run build`, `npm run verify` starts the static server on `127.0.0.1:8876`, drives the page with Playwright's Chromium and runs 15 assertions: rendered node kinds and names plus the kind→fill mapping, the legend, propagation arrows with their kind→line-style mapping, runtime/UI consistency of nodes (by id) and edges (by `(sourceId, targetId)` pairs, compared against `captureGraph()` / `unitGraph()` through the demo-only `window.__effectorGraphDemo` hook), ownership and link edges in the internal view, search across the render cap, dispose, and zero console/page errors.

Text artifacts are written to `verification/artifacts/` at the repository root: the live kernel graph (`graph-runtime.json`), the rendered DOM summary (`dom-summary.json`, `dom-summary-full.json`), a self-contained static rendering (`graph-units.html`) and the check results (`browser-checks.json`). Screenshots go to `verification/screenshots/`.

The `window.__effectorGraphDemo` hook exists only in this demo bundle so the verification script can read the same capture that feeds the view; it is not part of the published API.

The script resolves `playwright` from the local `node_modules`, the `npx` cache, or the path in `PLAYWRIGHT_MODULE`. To install it explicitly:

```bash
npm i -D playwright
npx playwright install chromium
```

## Expected result

The page shows counters and a graph panel:

- `$count` is a green store, `increment`/`reset` are blue events, `saveCount` is an orange effect.
- Solid arrows follow real runtime propagation. For example `increment` reaches `$count` and `saveCount`, and `$count` reaches `$doubled` and the combined store.
- The unit view hides internal computation nodes and domain nodes by default. Tick **Show internal nodes and ownership** to see the full graph, including `sample`, `on`, link nodes and dashed/dotted ownership edges.
- **Increment** updates the UI and re-renders the graph; **Reset** resets `$count`.
- **Add 300 stores** adds 300 new roots after capture, then the viewer reports that rendering is limited to 250 nodes. Type `$extra-299` into the search box to find one (search filters the current projection before the render cap).
- **Dispose visualizer** removes the SVG and stops graph capture; subsequent graph refreshes are no-ops.

The legend explains colors and edge kinds:

| Visual | Meaning |
| --- | --- |
| Green card | store |
| Blue card | event |
| Orange card | effect |
| Solid arrow | `node.next` propagation |
| Dashed arrow | `family.owners` ownership (owner points to the owned node) |
| Dotted arrow | `family.links` link association |

## How it works

The demo calls `captureGraph()` before declaring units, then mounts the viewer:

```ts
import { captureGraph, mountGraph } from "effector/inspector";

const capture = captureGraph();
const increment = createEvent({ name: "increment" });
const $count = createStore(0, { name: "$count" }).on(increment, n => n + 1);

const viewer = mountGraph(document.getElementById("graph")!, capture);
```

`captureGraph()` subscribes to `inspectGraph` with an `onNode` callback and remembers every unit node declared after the subscription. `snapshot()` then walks `next`, `family.links` and `family.owners` from those roots, prunes roots cleared by `clearNode`, and deduplicates edges by `(source, target, kind)`. Reading a snapshot never writes to effector.

The viewer's default projection (`unitGraph`) walks only propagation edges and collapses internal nodes until it reaches the next unit; self-loops and backward relationships are preserved. Layout uses an iterative Kosaraju SCC pass, so cycles and large graphs terminate. Rendering is capped at 250 nodes; search filters the full current projection before that cap.

The API exposed by `inspectGraph` is documented in [`documentation/src/content/docs/en/api/effector/inspect.mdx`](../../documentation/src/content/docs/en/api/effector/inspect.mdx). The reusable capture/view code is published as the `effector/inspector` entry point (`packages/effector/inspector.ts`), backed by [`src/inspector`](../../src/inspector).

## Limitations

- Capture is opt-in and only sees units declared after `captureGraph()` is called. Units created before it are not replayed.
- A unit cleared with `clearNode` disappears from the next snapshot, but roots are retained in the capture until then.
- Node objects are read-only by contract. Mutating `next` or `family` changes effector behavior.
- The view shows graph structure, not store values or a time-travel history.
- The demo itself is not published as a package; it always builds against the checked-out sources.
