import {
  clearNode,
  createEffect,
  createEvent,
  createNode,
  createStore,
  sample,
  withRegion,
} from 'effector'
import type {Node} from 'effector'
import {inspectGraph} from 'effector/inspect'
import {captureGraph, unitGraph} from '../../inspector'
import type {GraphData} from '../../inspector'

const idOf = (graph: GraphData, name: string, kind?: string) => {
  const node = graph.nodes.find(
    item => item.name === name && (!kind || item.kind === kind),
  )
  if (!node) throw new Error(`node not found: ${name}`)
  return node.id
}

describe('inspectGraph onNode', () => {
  test('is opt-in and reports actual unit nodes until unsubscribed', () => {
    const nodes: Node[] = []
    const stop = inspectGraph({
      fn() {},
      onNode(node) {
        nodes.push(node)
      },
    })

    const event = createEvent({name: 'captured event'})

    expect(nodes).toContain((event as any).graphite)
    expect(nodes.some(node => node.meta.name === 'captured event')).toBe(true)

    const owners: Node[] = (event as any).graphite.family.owners
    expect(Array.isArray(owners)).toBe(true)
    expect(owners.map(owner => owner.id)).toEqual(expect.any(Array))

    const captured = nodes.length
    stop.unsubscribe()
    createEvent({name: 'not captured'})

    expect(nodes).toHaveLength(captured)
    clearNode(event)
  })

  test('does not report synthetic region declarations as nodes', () => {
    const nodes: Node[] = []
    const region = createNode({meta: {name: 'region root'}})
    const stop = inspectGraph({
      fn() {},
      onNode(node) {
        nodes.push(node)
      },
    })

    withRegion(region, () => createEvent({name: 'regional event'}))
    stop()

    expect(nodes.some(node => node.meta.name === 'regional event')).toBe(true)
    expect(nodes).not.toContain(region)
    clearNode(region, {deep: true})
  })

  test('declaration subscription works without onNode', () => {
    const declarations: any[] = []
    const stop = inspectGraph({
      fn(declaration) {
        declarations.push(declaration)
      },
    })
    const event = createEvent({name: 'ordinary event'})
    stop()

    expect(declarations).toHaveLength(1)
    expect(declarations[0]).toMatchObject({
      type: 'unit',
      kind: 'event',
      name: 'ordinary event',
    })
    expect(declarations[0]).not.toHaveProperty('graph')
    expect(declarations[0]).not.toHaveProperty('node')
    clearNode(event)
  })
})

describe('captureGraph', () => {
  test('reads real relationships from live kernel nodes', async () => {
    const capture = captureGraph()
    const clock = createEvent({name: 'clock'})
    const $source = createStore(2, {name: '$source'}).on(clock, n => n + 1)
    const fx = createEffect({
      name: 'targetFx',
      handler: async (value: number) => value * 2,
    })
    sample({source: $source, clock, target: fx})

    const full = capture.snapshot()
    const sourceId = idOf(full, '$source', 'store')
    const fxId = idOf(full, 'targetFx', 'effect')
    const sampleNode = full.nodes.find(node => node.kind === 'sample')

    expect(sampleNode).toBeDefined()
    expect(full.edges).toContainEqual({
      source: sourceId,
      target: sampleNode!.id,
      kind: 'owner',
    })

    const units = unitGraph(full)
    expect(units.edges).toContainEqual({
      source: idOf(full, 'clock', 'event'),
      target: sourceId,
      kind: 'next',
    })
    expect(units.edges).toContainEqual({
      source: idOf(full, 'clock', 'event'),
      target: fxId,
      kind: 'next',
    })
    expect(units.nodes.some(node => node.kind === 'sample')).toBe(false)
    expect(capture.snapshot()).toEqual(full)

    clock()
    expect($source.getState()).toBe(3)
    expect(await fx(5)).toBe(10)
    expect(fx.pending.getState()).toBe(false)

    capture.dispose()
    clearNode(clock)
    clearNode($source)
    clearNode(fx)
  })

  test('reads relationships added after unit declarations', () => {
    const capture = captureGraph()
    const trigger = createEvent({name: 'later trigger'})
    const target = createStore(0, {name: 'later target'})
    const edge = {
      source: idOf(capture.snapshot(), 'later trigger'),
      target: idOf(capture.snapshot(), 'later target'),
      kind: 'next' as const,
    }

    expect(unitGraph(capture.snapshot()).edges).not.toContainEqual(edge)

    target.on(trigger, value => value + 1)

    expect(unitGraph(capture.snapshot()).edges).toContainEqual(edge)

    capture.dispose()
    clearNode(trigger)
    clearNode(target)
  })

  test('cleared links disappear from later snapshots', () => {
    const capture = captureGraph()
    const event = createEvent({name: 'source'})
    const store = createStore(0, {name: 'destination'}).on(event, n => n + 1)

    const before = unitGraph(capture.snapshot())
    const edge = {
      source: idOf(before, 'source'),
      target: idOf(before, 'destination'),
      kind: 'next' as const,
    }
    expect(before.edges).toContainEqual(edge)

    clearNode(store)

    const after = unitGraph(capture.snapshot())
    expect(after.edges).not.toContainEqual(edge)
    expect(after.nodes.some(node => node.name === 'destination')).toBe(false)
    expect(after.edges.length).toBeLessThan(before.edges.length)

    capture.dispose()
    clearNode(event)
  })

  test('does not replay units created before the capture', () => {
    const event = createEvent({name: 'old event'})
    const capture = captureGraph()
    createEvent({name: 'new event'})
    const snapshot = capture.snapshot()

    expect(snapshot.nodes.some(node => node.name === 'new event')).toBe(true)
    expect(snapshot.nodes.some(node => node.name === 'old event')).toBe(false)

    capture.dispose()
    clearNode(event)
  })

  test('dispose releases capture and is idempotent', () => {
    const capture = captureGraph()
    createStore(0, {name: '$retained'})
    expect(capture.snapshot().nodes.length).toBeGreaterThan(0)

    capture.dispose()
    capture.dispose()
    createEvent({name: 'after dispose'})

    expect(capture.snapshot()).toEqual({nodes: [], edges: []})
  })
})
