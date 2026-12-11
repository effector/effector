import {combine, createEffect, createEvent, createStore, sample} from 'effector'
import {captureGraph, mountGraph, unitGraph} from 'effector/inspector'

const capture = captureGraph()

const increment = createEvent({name: 'increment'})
const reset = createEvent({name: 'reset'})
const $count = createStore(0, {name: '$count'})
  .on(increment, count => count + 1)
  .reset(reset)
const $doubled = $count.map(count => count * 2, {name: '$doubled'})
const $summary = combine({count: $count, doubled: $doubled})

const save = createEffect({
  name: 'saveCount',
  handler: async (value: number) => {
    await new Promise(resolve => setTimeout(resolve, 250))
    return value
  },
})
sample({source: $count, clock: increment, target: save})

const state = document.getElementById('state')!
const effectStatus = document.getElementById('effect-status')!

$summary.watch(summary => {
  state.textContent = `count: ${summary.count} · doubled: ${summary.doubled}`
})
save.pending.watch(pending => {
  effectStatus.textContent = pending ? 'saveCount: running' : 'saveCount: idle'
})
save.doneData.watch(value => {
  effectStatus.textContent = `saveCount: done with ${value}`
})
save.failData.watch(error => {
  effectStatus.textContent = `saveCount: failed (${String(error)})`
})

const viewer = mountGraph(document.getElementById('graph')!, capture)

const onClick = (id: string, handler: () => void) => {
  document.getElementById(id)!.addEventListener('click', handler)
}

onClick('increment', () => {
  increment()
  viewer.refresh()
})
onClick('reset', () => {
  reset()
  viewer.refresh()
})
onClick('more', () => {
  for (let index = 0; index < 300; index++) {
    createStore(index, {name: `$extra-${index}`})
  }
  viewer.refresh()
})
onClick('dispose', () => {
  viewer.dispose()
  capture.dispose()
  effectStatus.textContent = 'visualizer and capture disposed'
})

// Exposed for the local Playwright verification script only (see verify.cjs);
// not part of the published API.
;(window as any).__effectorGraphDemo = {capture, unitGraph, viewer}
