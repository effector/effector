import {
  benchmarkDefaults,
  buildBenchmarkSource,
  type BenchmarkOptions,
} from '../benchmarkSource'
import type {PerfReport} from '../perfConfig'

type Watcher = (value: any) => void

// Minimal effector-compatible stub: enough of the graph semantics to execute
// the benchmark source locally and check its integrity bookkeeping. Real
// timings still come only from BrowserStack devices.
function createEvent() {
  const watchers: Watcher[] = []
  const event: any = (payload?: unknown) => {
    for (const watcher of [...watchers]) watcher(payload)
  }
  event.watch = (watcher: Watcher) => {
    watchers.push(watcher)
    return () => {}
  }
  return event
}

function createStore(initial: any) {
  let state = initial
  const watchers: Watcher[] = []
  function setState(next: any) {
    state = next
    for (const watcher of [...watchers]) watcher(state)
  }
  const store: any = {
    getState: () => state,
    watch(watcher: Watcher) {
      watchers.push(watcher)
      watcher(state)
      return () => {}
    },
    on(event: any, reducer: (state: any, payload: any) => any) {
      event.watch((payload: any) => setState(reducer(state, payload)))
      return store
    },
    map(fn: (value: any) => any) {
      const derived = createStore(fn(state))
      store.watch((value: any) => derived.__set(fn(value)))
      return derived
    },
  }
  store.__set = setState
  return store
}

function combine(a: any, b: any, fn: (a: any, b: any) => any) {
  const derived = createStore(fn(a.getState(), b.getState()))
  let last = derived.getState()
  const recompute = () => {
    const next = fn(a.getState(), b.getState())
    if (!Object.is(next, last)) {
      last = next
      derived.__set(next)
    }
  }
  a.watch(recompute)
  b.watch(recompute)
  return derived
}

const effectorStub = {createEvent, createStore, combine}

const smallOptions: Partial<BenchmarkOptions> = {
  rounds: 3,
  startIterations: 256,
  maxIterations: 2048,
  arrayStartIterations: 128,
  arrayMaxIterations: 1024,
}

async function runBenchmark(options: Partial<BenchmarkOptions>) {
  const source = buildBenchmarkSource(options)
  // eslint-disable-next-line no-new-func -- executes our own generated benchmark source, not external input
  const run = new Function('effector', `return (${source})()`) as (
    effector: unknown,
  ) => Promise<PerfReport>
  return run(effectorStub)
}

describe('buildBenchmarkSource', () => {
  test('produces syntactically valid source with default options', () => {
    const source = buildBenchmarkSource()
    // eslint-disable-next-line no-new-func -- syntax check for our own generated source
    expect(() => new Function(`return (${source})`)).not.toThrow()
    expect(source).toContain(`var ROUNDS = ${benchmarkDefaults.rounds}`)
    expect(source).toContain('effector.createEvent')
    expect(source).toContain('effector.combine')
    for (const metric of ['eventStore', 'combine', 'arrayReplace']) {
      expect(source).toContain(`'${metric}'`)
    }
  })

  test('applies option overrides', () => {
    const source = buildBenchmarkSource({rounds: 2, maxIterations: 512})
    expect(source).toContain('var ROUNDS = 2')
    expect(source).toContain('512')
  })
})

describe('benchmark execution with a stub effector', () => {
  test('measures three scenarios and keeps integrity bookkeeping', async () => {
    const report = await runBenchmark(smallOptions)

    expect(report.rows.map(row => row.name)).toEqual([
      'eventStore',
      'combine',
      'arrayReplace',
    ])
    for (const row of report.rows) {
      expect(Number.isFinite(row.iterations)).toBe(true)
      expect(row.iterations).toBeGreaterThanOrEqual(256)
      expect(row.iterations).toBeLessThanOrEqual(2048)
      expect(Number.isFinite(row.controlMedianMs)).toBe(true)
      expect(Number.isFinite(row.workloadMedianMs)).toBe(true)
      expect(row.workloadMedianMs).toBeGreaterThanOrEqual(0)
      expect(Number.isFinite(row.ratio)).toBe(true)
      expect(row.ratio).toBeGreaterThan(0)
      expect(row.rounds).toHaveLength(3)
      for (const round of row.rounds) {
        expect(Number.isFinite(round.controlMs)).toBe(true)
        expect(round.controlMs).toBeGreaterThan(0)
        expect(Number.isFinite(round.workloadMs)).toBe(true)
        expect(round.workloadMs).toBeGreaterThanOrEqual(0)
        expect(Number.isFinite(round.ratio)).toBe(true)
        expect(round.ratio).toBeGreaterThan(0)
      }
    }

    const {integrity} = report
    expect(integrity.eventState).toBe(integrity.eventSeq)
    expect(integrity.eventSeen).toBe(integrity.eventSeq + 1)
    expect(integrity.combineState).toBe(integrity.combineSeq)
    expect(integrity.combineSeen).toBe(integrity.combineSeq + 1)
    expect(integrity.arrayState).toBe(integrity.arraySeq)
    expect(integrity.arraySeen).toBe(integrity.arraySeq + 1)

    const controlChecks = [
      [report.rows[0], integrity.eventControlCount],
      [report.rows[1], integrity.combineControlCount],
      [report.rows[2], integrity.arrayControlCount],
    ] as const
    for (const [row, count] of controlChecks) {
      expect(count).toBeGreaterThanOrEqual(row.iterations * 3)
    }
    expect(Number.isFinite(integrity.eventControlChecksum)).toBe(true)
    expect(Number.isFinite(integrity.combineControlChecksum)).toBe(true)
    expect(Number.isFinite(integrity.arrayControlChecksum)).toBe(true)

    expect(JSON.parse(JSON.stringify(report))).toEqual(report)
  })
})
