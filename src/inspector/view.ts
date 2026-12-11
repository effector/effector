import type {GraphCapture, GraphData} from './graph'
import {layoutGraph, unitGraph} from './graph'

const SVG_NS = 'http://www.w3.org/2000/svg'
const NODE_WIDTH = 190
const NODE_HEIGHT = 62
const MAX_RENDERED_NODES = 250
const ZOOM_STEP = 1.25
const MIN_ZOOM = 0.3
const MAX_ZOOM = 3

const KIND_COLORS: Record<string, string> = {
  store: '#dff3e8',
  event: '#e3ecff',
  effect: '#ffe6c7',
}

const KIND_STROKES: Record<string, string> = {
  store: '#2f7d59',
  event: '#3b5fa8',
  effect: '#a05a11',
}

let markerSequence = 0

export interface GraphView {
  refresh(): void
  dispose(): void
}

const svgElement = (doc: Document, name: string) =>
  doc.createElementNS(SVG_NS, name)

const truncate = (value: string, limit: number) =>
  value.length > limit ? `${value.slice(0, limit - 1)}…` : value

function routePath(
  source: {x: number; y: number},
  target: {x: number; y: number},
  selfLoop: boolean,
  index: number,
) {
  const x1 = source.x + NODE_WIDTH
  const y1 = source.y + NODE_HEIGHT / 2
  const x2 = target.x
  const y2 = target.y + NODE_HEIGHT / 2

  if (selfLoop) {
    return `M${x1},${y1 - 4} C${x1 + 90},${y1 - 70} ${
      x1 + 90
    },${y1 + 70} ${x1},${y1 + 4}`
  }

  if (x2 > x1 + 40) {
    const middle = (x1 + x2) / 2
    return `M${x1},${y1} C${middle},${y1} ${middle},${y2} ${x2},${y2}`
  }

  const lane = 30 + (index % 8) * 8
  const bottom = Math.max(y1, y2) + NODE_HEIGHT + lane
  const left = Math.max(10, x2 - lane)
  return `M${x1},${y1} L${x1 + lane},${y1} L${
    x1 + lane
  },${bottom} L${left},${bottom} L${left},${y2} L${x2},${y2}`
}

export function mountGraph(
  container: HTMLElement,
  capture: GraphCapture,
): GraphView {
  const doc = container.ownerDocument
  let disposed = false
  let zoom = 1

  const panel = doc.createElement('section')
  panel.className = 'effector-graph'
  panel.setAttribute('aria-label', 'Effector graph visualizer')

  const heading = doc.createElement('h2')
  heading.textContent = 'Effector graph'

  const controls = doc.createElement('div')
  controls.className = 'effector-graph-controls'

  const search = doc.createElement('input')
  search.type = 'search'
  search.placeholder = 'Find a unit by name or ID'
  search.setAttribute('aria-label', 'Find a unit by name or ID')

  const showInternal = doc.createElement('input')
  showInternal.type = 'checkbox'
  const showInternalLabel = doc.createElement('label')
  showInternalLabel.append(showInternal, ' Show internal nodes and ownership')

  const refreshButton = doc.createElement('button')
  refreshButton.type = 'button'
  refreshButton.textContent = 'Refresh graph'

  const zoomOutButton = doc.createElement('button')
  zoomOutButton.type = 'button'
  zoomOutButton.textContent = 'Zoom out'

  const zoomInButton = doc.createElement('button')
  zoomInButton.type = 'button'
  zoomInButton.textContent = 'Zoom in'

  controls.append(
    search,
    showInternalLabel,
    refreshButton,
    zoomOutButton,
    zoomInButton,
  )

  const status = doc.createElement('p')
  status.className = 'effector-graph-status'
  status.setAttribute('aria-live', 'polite')

  const legend = doc.createElement('p')
  legend.className = 'effector-graph-legend'
  legend.textContent =
    'Green: store · Blue: event · Orange: effect. Solid arrows: updates; dashed arrows: ownership; dotted arrows: links.'

  const viewport = doc.createElement('div')
  viewport.className = 'effector-graph-viewport'

  const svg = svgElement(doc, 'svg')
  svg.setAttribute('role', 'img')
  svg.setAttribute(
    'aria-label',
    'Directed relationships between Effector stores, events, effects and internal nodes',
  )
  viewport.append(svg)

  panel.append(heading, controls, status, legend, viewport)
  container.append(panel)

  const markerId = `effector-graph-arrow-${markerSequence++}`

  const render = () => {
    if (disposed) return

    const complete = capture.snapshot()
    const graph = showInternal.checked ? complete : unitGraph(complete)
    const query = search.value.trim().toLowerCase()
    const matches = new Set<string>()

    if (query) {
      graph.nodes.forEach(node => {
        if (`${node.name} ${node.id}`.toLowerCase().includes(query)) {
          matches.add(node.id)
        }
      })
    }

    const selected = new Set(matches)
    if (query) {
      graph.edges.forEach(edge => {
        if (matches.has(edge.source) || matches.has(edge.target)) {
          selected.add(edge.source)
          selected.add(edge.target)
        }
      })
    }

    const filtered = query
      ? graph.nodes.filter(node => selected.has(node.id))
      : graph.nodes
    const renderedNodes = filtered.slice(0, MAX_RENDERED_NODES)
    const renderedIds = new Set(renderedNodes.map(node => node.id))
    const renderedEdges = graph.edges.filter(
      edge => renderedIds.has(edge.source) && renderedIds.has(edge.target),
    )
    const shown: GraphData = {nodes: renderedNodes, edges: renderedEdges}
    const positions = layoutGraph(shown)
    const names = new Map(graph.nodes.map(node => [node.id, node.name]))
    const truncated = filtered.length > MAX_RENDERED_NODES

    let baseWidth = 560
    let baseHeight = 220
    renderedNodes.forEach(node => {
      const position = positions.get(node.id)!
      baseWidth = Math.max(baseWidth, position.x + NODE_WIDTH + 120)
      baseHeight = Math.max(baseHeight, position.y + NODE_HEIGHT + 140)
    })
    const width = Math.round(baseWidth * zoom)
    const height = Math.round(baseHeight * zoom)

    while (svg.firstChild) svg.removeChild(svg.firstChild)
    svg.setAttribute('viewBox', `0 0 ${baseWidth} ${baseHeight}`)
    svg.setAttribute('width', String(width))
    svg.setAttribute('height', String(height))
    svg.style.width = `${width}px`
    svg.style.height = `${height}px`

    const defs = svgElement(doc, 'defs')
    const marker = svgElement(doc, 'marker')
    marker.setAttribute('id', markerId)
    marker.setAttribute('viewBox', '0 0 8 8')
    marker.setAttribute('refX', '7')
    marker.setAttribute('refY', '4')
    marker.setAttribute('markerWidth', '7')
    marker.setAttribute('markerHeight', '7')
    marker.setAttribute('orient', 'auto')
    const arrow = svgElement(doc, 'path')
    arrow.setAttribute('d', 'M0,0 L8,4 L0,8 z')
    arrow.setAttribute('fill', '#596b86')
    marker.append(arrow)
    defs.append(marker)
    svg.append(defs)

    renderedEdges.forEach((edge, index) => {
      const source = positions.get(edge.source)!
      const target = positions.get(edge.target)!
      const path = svgElement(doc, 'path')
      path.setAttribute(
        'd',
        routePath(source, target, edge.source === edge.target, index),
      )
      path.setAttribute('fill', 'none')
      path.setAttribute(
        'stroke',
        edge.kind === 'next'
          ? '#596b86'
          : edge.kind === 'owner'
            ? '#7d8ca3'
            : '#9aa7ba',
      )
      path.setAttribute('stroke-width', edge.kind === 'next' ? '1.6' : '1.2')
      if (edge.kind === 'owner') path.setAttribute('stroke-dasharray', '8 5')
      if (edge.kind === 'link') path.setAttribute('stroke-dasharray', '2 4')
      path.setAttribute('marker-end', `url(#${markerId})`)
      path.setAttribute('data-kind', edge.kind)
      path.setAttribute('data-source', edge.source)
      path.setAttribute('data-target', edge.target)
      const title = svgElement(doc, 'title')
      title.textContent = `${edge.kind}: ${names.get(edge.source)} → ${names.get(
        edge.target,
      )}`
      path.append(title)
      svg.append(path)
    })

    renderedNodes.forEach(node => {
      const position = positions.get(node.id)!
      const group = svgElement(doc, 'g')
      group.setAttribute('data-kind', node.kind)
      group.setAttribute('data-id', node.id)
      group.setAttribute('transform', `translate(${position.x}, ${position.y})`)

      const rect = svgElement(doc, 'rect')
      rect.setAttribute('width', String(NODE_WIDTH))
      rect.setAttribute('height', String(NODE_HEIGHT))
      rect.setAttribute('rx', '8')
      rect.setAttribute('fill', KIND_COLORS[node.kind] || '#eceff3')
      rect.setAttribute('stroke', KIND_STROKES[node.kind] || '#6b7280')

      const name = svgElement(doc, 'text')
      name.setAttribute('x', '12')
      name.setAttribute('y', '25')
      name.setAttribute('fill', '#1f2937')
      name.setAttribute('font-size', '13')
      name.textContent = truncate(node.name, 24)

      const detail = svgElement(doc, 'text')
      detail.setAttribute('x', '12')
      detail.setAttribute('y', '45')
      detail.setAttribute('fill', '#5b6b82')
      detail.setAttribute('font-size', '12')
      detail.textContent = `${node.kind} · ${node.id}`

      const title = svgElement(doc, 'title')
      title.textContent = `${node.name} (${node.kind}, ${node.id})`

      group.append(rect, name, detail, title)
      svg.append(group)
    })

    const summary = `${renderedNodes.length} of ${graph.nodes.length} nodes · ${
      renderedEdges.length
    } visible relationships`
    const limitMessage = truncated
      ? ` · limited to ${MAX_RENDERED_NODES}: search to focus the graph`
      : ''
    const emptyMessage = query && !matches.size ? ' · no matches' : ''
    status.textContent = summary + limitMessage + emptyMessage
  }

  const onZoomIn = () => {
    zoom = Math.min(MAX_ZOOM, zoom * ZOOM_STEP)
    render()
  }
  const onZoomOut = () => {
    zoom = Math.max(MIN_ZOOM, zoom / ZOOM_STEP)
    render()
  }
  const onRefresh = () => render()

  search.addEventListener('input', onRefresh)
  showInternal.addEventListener('change', onRefresh)
  refreshButton.addEventListener('click', onRefresh)
  zoomInButton.addEventListener('click', onZoomIn)
  zoomOutButton.addEventListener('click', onZoomOut)

  render()

  return {
    refresh: render,
    dispose() {
      if (disposed) return
      disposed = true
      search.removeEventListener('input', onRefresh)
      showInternal.removeEventListener('change', onRefresh)
      refreshButton.removeEventListener('click', onRefresh)
      zoomInButton.removeEventListener('click', onZoomIn)
      zoomOutButton.removeEventListener('click', onZoomOut)
      panel.remove()
    },
  }
}
