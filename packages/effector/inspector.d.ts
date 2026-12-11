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

export function captureGraph(): GraphCapture

export function unitGraph(graph: GraphData): GraphData

export function layoutGraph(
  graph: GraphData,
): Map<string, {x: number; y: number}>

export interface GraphView {
  refresh(): void
  dispose(): void
}

export function mountGraph(
  container: HTMLElement,
  capture: GraphCapture,
): GraphView
