/** @jest-environment jsdom */
import {allSettled, createEvent, createStore, fork} from 'effector'
import {mountGraph} from './graph'

test('follows observed relationships, including units with identical names', async () => {
  const click = createEvent('click')
  const first = createStore(0, {name: 'counter'}).on(click, n => n + 1)
  createStore(1, {name: 'counter'}).on(click, n => n + 1)
  first.map(n => n * 2)
  const root = document.createElement('div')
  const dispose = mountGraph(root)
  try {
    click()
    click()
    await Promise.resolve()
    const targets = root.querySelectorAll('button')
    expect(targets).toHaveLength(2)
    expect(targets[0].textContent).not.toEqual(targets[1].textContent)
    targets[0].click()
    expect(root.querySelector('select').selectedOptions[0].textContent).toBe(
      targets[0].textContent,
    )
    const [inputs, outputs] = root.querySelectorAll('section')
    expect(inputs.textContent).toContain('click (event')
    expect(outputs.textContent).toContain('counter → *')
  } finally {
    dispose()
  }
})

test('isolates scopes and cancels pending renders on teardown', async () => {
  const changed = createEvent('changed')
  const root = document.createElement('div')
  const scope = fork()
  const dispose = mountGraph(root, scope)
  await allSettled(changed, {scope: fork()})
  expect(root.querySelector('option')).toBeNull()
  await allSettled(changed, {scope})
  expect(root.querySelector('option').textContent).toContain('changed')
  dispose()

  const stop = mountGraph(root)
  changed()
  stop()
  changed()
  await Promise.resolve()
  expect(root.childElementCount).toBe(0)
})
