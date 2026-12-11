import type {Node} from 'effector'
import {inspectGraph} from 'effector/inspect'

export type EdgeKind = 'next' | 'owner' | 'link'

export type Vertex = {
  id: string
  name: string
  kind: string
  unit: boolean
}

export type Edge = {
  source: string
  target: string
  kind: EdgeKind
}

export type GraphData = {
  nodes: Vertex[]
  edges: Edge[]
}

export interface GraphCapture {
  snapshot(): GraphData
  dispose(): void
}

const UNIT_KINDS = new Set(['event', 'store', 'effect', 'domain'])
const COLUMN_WIDTH = 260
const ROW_HEIGHT = 104
const PADDING_X = 40
const PADDING_Y = 40

const emptyGraph = (): GraphData => ({nodes: [], edges: []})

const edgeKey = (edge: Edge) =>
  `${edge.source}\u0000${edge.target}\u0000${edge.kind}`

const readVertex = (node: Node): Vertex => {
  const kind = String(node.meta.op || node.family.type || 'node')
  const name = node.meta.name == null ? kind : String(node.meta.name)

  return {id: node.id, name, kind, unit: UNIT_KINDS.has(kind)}
}

export function captureGraph(): GraphCapture {
  const roots = new Map<string, Node>()
  let disposed = false

  const subscription = inspectGraph({
    fn() {},
    onNode(node) {
      if (!disposed) roots.set(node.id, node)
    },
  })

  return {
    snapshot() {
      if (disposed) return emptyGraph()

      roots.forEach((node, id) => {
        if ((node.scope as unknown) == null) roots.delete(id)
      })

      const nodes = new Map<string, Vertex>()
      const edges = new Map<string, Edge>()
      const queue = Array.from(roots.values())

      for (let cursor = 0; cursor < queue.length; cursor++) {
        const node = queue[cursor]
        if (nodes.has(node.id)) continue
        nodes.set(node.id, readVertex(node))

        const push = (source: Node, target: Node, kind: EdgeKind) => {
          const edge: Edge = {source: source.id, target: target.id, kind}
          edges.set(edgeKey(edge), edge)
          queue.push(target)
        }

        node.next.forEach(target => push(node, target, 'next'))
        node.family.links.forEach(target => push(node, target, 'link'))
        node.family.owners.forEach(owner => {
          const edge: Edge = {source: owner.id, target: node.id, kind: 'owner'}
          edges.set(edgeKey(edge), edge)
          queue.push(owner)
        })
      }

      return {
        nodes: Array.from(nodes.values()),
        edges: Array.from(edges.values()),
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      subscription()
      roots.clear()
    },
  }
}

export function unitGraph(graph: GraphData): GraphData {
  const visible = new Set(
    graph.nodes
      .filter(node => node.unit && node.kind !== 'domain')
      .map(node => node.id),
  )
  if (!visible.size) return emptyGraph()

  const outgoing = new Map<string, string[]>()
  graph.edges.forEach(edge => {
    if (edge.kind !== 'next') return
    const targets = outgoing.get(edge.source)
    if (targets) targets.push(edge.target)
    else outgoing.set(edge.source, [edge.target])
  })

  const edges = new Map<string, Edge>()

  visible.forEach(source => {
    const seen = new Set([source])
    const queue = [...(outgoing.get(source) || [])]

    for (let cursor = 0; cursor < queue.length; cursor++) {
      const target = queue[cursor]
      if (visible.has(target)) {
        const edge: Edge = {source, target, kind: 'next'}
        edges.set(edgeKey(edge), edge)
        continue
      }
      if (seen.has(target)) continue
      seen.add(target)
      queue.push(...(outgoing.get(target) || []))
    }
  })

  return {
    nodes: graph.nodes.filter(node => visible.has(node.id)),
    edges: Array.from(edges.values()),
  }
}

export function layoutGraph(
  graph: GraphData,
): Map<string, {x: number; y: number}> {
  const forward = new Map<string, string[]>()
  const reverse = new Map<string, string[]>()

  graph.nodes.forEach(node => {
    forward.set(node.id, [])
    reverse.set(node.id, [])
  })
  graph.edges.forEach(edge => {
    const targets = forward.get(edge.source)
    const sources = reverse.get(edge.target)
    if (!targets || !sources) return
    targets.push(edge.target)
    sources.push(edge.source)
  })

  const visited = new Set<string>()
  const order: string[] = []

  graph.nodes.forEach(node => {
    if (visited.has(node.id)) return
    visited.add(node.id)
    const stack = [{id: node.id, offset: 0}]

    while (stack.length) {
      const frame = stack[stack.length - 1]
      const targets = forward.get(frame.id) || []
      if (frame.offset < targets.length) {
        const target = targets[frame.offset++]
        if (!visited.has(target)) {
          visited.add(target)
          stack.push({id: target, offset: 0})
        }
      } else {
        order.push(frame.id)
        stack.pop()
      }
    }
  })

  const groupByNode = new Map<string, number>()
  const groups: string[][] = []

  for (let index = order.length - 1; index >= 0; index--) {
    const start = order[index]
    if (groupByNode.has(start)) continue
    const group: string[] = []
    const queue = [start]
    groupByNode.set(start, groups.length)

    for (let cursor = 0; cursor < queue.length; cursor++) {
      const id = queue[cursor]
      group.push(id)
      ;(reverse.get(id) || []).forEach(source => {
        if (!groupByNode.has(source)) {
          groupByNode.set(source, groups.length)
          queue.push(source)
        }
      })
    }
    groups.push(group)
  }

  const ranks = groups.map(() => 0)

  groups.forEach((group, groupIndex) => {
    group.forEach(id => {
      ;(forward.get(id) || []).forEach(target => {
        const targetGroup = groupByNode.get(target)!
        if (targetGroup !== groupIndex) {
          ranks[targetGroup] = Math.max(
            ranks[targetGroup],
            ranks[groupIndex] + 1,
          )
        }
      })
    })
  })

  const rows = new Map<number, number>()
  const positions = new Map<string, {x: number; y: number}>()

  groups.forEach((group, groupIndex) => {
    const rank = ranks[groupIndex]
    group.forEach(id => {
      const row = rows.get(rank) || 0
      positions.set(id, {
        x: PADDING_X + rank * COLUMN_WIDTH,
        y: PADDING_Y + row * ROW_HEIGHT,
      })
      rows.set(rank, row + 1)
    })
  })

  return positions
}
