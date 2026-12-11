import {clearNode, combine, createEvent, createStore, forward} from 'effector'
import {JSDOM} from 'jsdom'
import {muteErrors} from 'effector/fixtures'
import {captureGraph, layoutGraph, mountGraph, unitGraph} from '../../inspector'
import type {GraphData} from '../../inspector'

muteErrors(['forward', 'guard', 'branch computation stopped'])

const idOf = (graph: GraphData, name: string, kind?: string) => {
  const node = graph.nodes.find(
    item => item.name === name && (!kind || item.kind === kind),
  )
  if (!node) throw new Error(`node not found: ${name}`)
  return node.id
}

describe('graph projection', () => {
  test('unitGraph keeps propagation through maps and forward', () => {
    const capture = captureGraph()
    const $a = createStore(1, {name: '$a'})
    const $b = $a.map(value => value + 1)
    const $combined = combine({a: $a, b: $b})
    const from = createEvent({name: 'forward from'})
    const to = createEvent({name: 'forward to'})
    forward({from, to})

    const full = capture.snapshot()
    const units = unitGraph(full)
    const aId = idOf(full, '$a', 'store')
    const mapped = units.nodes.find(
      node =>
        node.kind === 'store' &&
        node.id !== aId &&
        !node.name.toLowerCase().includes('combine'),
    )

    expect(full.nodes.some(node => !node.unit)).toBe(true)
    expect(mapped).toBeDefined()
    expect(units.edges).toContainEqual({
      source: aId,
      target: mapped!.id,
      kind: 'next',
    })
    expect(units.edges).toContainEqual({
      source: idOf(full, 'forward from', 'event'),
      target: idOf(full, 'forward to', 'event'),
      kind: 'next',
    })

    const combined = units.nodes.find(
      node =>
        node.kind === 'store' &&
        node.id !== aId &&
        node.id !== mapped!.id &&
        node.name.toLowerCase().includes('combine'),
    )
    expect(combined).toBeDefined()
    expect(units.edges).toContainEqual({
      source: aId,
      target: combined!.id,
      kind: 'next',
    })
    expect(units.edges).toContainEqual({
      source: mapped!.id,
      target: combined!.id,
      kind: 'next',
    })

    const keys = full.edges.map(
      edge => `${edge.source}|${edge.target}|${edge.kind}`,
    )
    expect(new Set(keys).size).toBe(keys.length)

    capture.dispose()
    clearNode($combined)
    clearNode($b)
    clearNode($a)
    clearNode(from)
    clearNode(to)
  })

  test('layoutGraph keeps cycles in one column and terminates', () => {
    const graph: GraphData = {
      nodes: [
        {id: 'a', name: 'A', kind: 'event', unit: true},
        {id: 'b', name: 'B', kind: 'store', unit: true},
        {id: 'op', name: 'operation', kind: 'sample', unit: false},
      ],
      edges: [
        {source: 'a', target: 'op', kind: 'next'},
        {source: 'op', target: 'a', kind: 'next'},
        {source: 'a', target: 'b', kind: 'next'},
        {source: 'b', target: 'a', kind: 'next'},
      ],
    }

    const units = unitGraph(graph)
    expect(units.nodes.map(node => node.id)).toEqual(['a', 'b'])
    expect(units.edges).toContainEqual({
      source: 'a',
      target: 'a',
      kind: 'next',
    })

    const positions = layoutGraph(units)
    expect(positions.size).toBe(2)
    expect(positions.get('a')!.x).toBe(positions.get('b')!.x)
    expect(positions.get('a')!.y).not.toBe(positions.get('b')!.y)
  })
})

describe('mountGraph', () => {
  test('renders real units, colors kinds, zooms and cleans up', () => {
    const capture = captureGraph()
    const event = createEvent({name: 'visible event'})
    const store = createStore(0, {name: '<unsafe-name>'}).on(
      event,
      value => value + 1,
    )

    const dom = new JSDOM('<main></main><aside></aside>')
    const main = dom.window.document.querySelector('main')! as HTMLElement
    const aside = dom.window.document.querySelector('aside')! as HTMLElement
    const first = mountGraph(main, capture)
    const second = mountGraph(aside, capture)

    expect(main.querySelectorAll('svg g[data-kind]').length).toBeGreaterThan(0)
    expect(main.querySelectorAll('unsafe-name')).toHaveLength(0)
    expect(main.querySelector('svg')!.textContent).toContain('<unsafe-name>')

    const fill = (kind: string) =>
      main.querySelector(`g[data-kind="${kind}"] rect`)!.getAttribute('fill')
    expect(fill('store')).toBe('#dff3e8')
    expect(fill('event')).toBe('#e3ecff')
    expect(main.textContent).toContain('store ·')
    expect(main.textContent).toContain('Green: store')
    expect(main.textContent).toContain('dashed arrows: ownership')

    const eventId = main
      .querySelector('g[data-kind="event"]')!
      .getAttribute('data-id')
    const storeId = main
      .querySelector('g[data-kind="store"]')!
      .getAttribute('data-id')
    const nextEdge = main.querySelector(
      `path[data-kind="next"][data-source="${eventId}"][data-target="${storeId}"]`,
    )
    expect(nextEdge).not.toBeNull()
    expect(nextEdge!.querySelector('title')!.textContent).toContain('next:')

    const firstMarker = main.querySelector('marker')!.getAttribute('id')
    const secondMarker = aside.querySelector('marker')!.getAttribute('id')
    expect(firstMarker).not.toBe(secondMarker)

    const unitCards = main.querySelectorAll('svg g[data-kind]').length
    const showInternal = main.querySelector(
      'input[type="checkbox"]',
    )! as HTMLInputElement
    showInternal.checked = true
    showInternal.dispatchEvent(new dom.window.Event('change', {bubbles: true}))

    expect(main.querySelectorAll('svg g[data-kind]').length).toBeGreaterThan(
      unitCards,
    )
    const ownerPaths = main.querySelectorAll('path[data-kind="owner"]')
    const linkPaths = main.querySelectorAll('path[data-kind="link"]')
    expect(ownerPaths.length).toBeGreaterThan(0)
    expect(linkPaths.length).toBeGreaterThan(0)
    ownerPaths.forEach(path =>
      expect(path.getAttribute('stroke-dasharray')).toBe('8 5'),
    )
    linkPaths.forEach(path =>
      expect(path.getAttribute('stroke-dasharray')).toBe('2 4'),
    )

    const svg = main.querySelector('svg')! as SVGElement
    const width = svg.style.width
    Array.from(main.querySelectorAll('button'))
      .find(button => button.textContent === 'Zoom in')!
      .click()
    expect(svg.style.width).not.toBe(width)

    first.dispose()
    first.refresh()
    expect(main.children).toHaveLength(0)
    second.dispose()
    expect(aside.children).toHaveLength(0)

    capture.dispose()
    clearNode(store)
    clearNode(event)
    dom.window.close()
  })

  test('limits rendered nodes but searches the full capture', () => {
    const capture = captureGraph()
    const clock = createEvent({name: 'large clock'})
    const stores = Array.from({length: 600}, (_, index) =>
      createStore(index, {name: `$large-${index}`}).on(
        clock,
        value => value + 1,
      ),
    )

    const fullUnits = unitGraph(capture.snapshot())
    expect(fullUnits.nodes.filter(node => node.kind === 'store')).toHaveLength(
      600,
    )

    const dom = new JSDOM('<main></main>')
    const main = dom.window.document.querySelector('main')! as HTMLElement
    const view = mountGraph(main, capture)

    expect(main.querySelectorAll('svg g[data-kind]')).toHaveLength(250)
    expect(main.textContent).toContain('limited to 250')

    const search = main.querySelector(
      'input[type="search"]',
    )! as HTMLInputElement
    search.value = '$large-599'
    search.dispatchEvent(new dom.window.Event('input', {bubbles: true}))

    expect(main.querySelector('svg')!.textContent).toContain('$large-599')
    expect(main.textContent).not.toContain('limited to 250')

    view.dispose()
    capture.dispose()
    clearNode(clock)
    stores.forEach(store => clearNode(store))
    dom.window.close()
  })
})
