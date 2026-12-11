/* eslint-disable no-unused-vars */
import type {Node} from 'effector'
import type {
  Edge,
  EdgeKind,
  GraphCapture,
  GraphData,
  GraphView,
  Vertex,
} from 'effector/inspector'

const typecheck = '{global}'

type InspectModule = typeof import('effector/inspect')
type InspectorModule = typeof import('effector/inspector')

function checkInspectGraph(api: InspectModule) {
  const stop = api.inspectGraph({
    fn(declaration) {
      if (declaration.type === 'unit') {
        const kind: string = declaration.kind
        const name: string | undefined = declaration.name
      }
    },
    onNode(node) {
      const owners: Node[] = node.family.owners
      const links: Node[] = node.family.links
      const ownerIds: string[] = owners.map(owner => owner.id)
      const linkIds: string[] = links.map(link => link.id)
      const nextIds: string[] = node.next.map(target => target.id)
    },
  })
  stop.unsubscribe()
}

function checkInspector(
  api: InspectorModule,
  capture: GraphCapture,
  container: HTMLElement,
) {
  const graph: GraphData = capture.snapshot()
  const vertices: Vertex[] = graph.nodes
  const edges: Edge[] = graph.edges
  const edgeKind: EdgeKind = 'owner'
  const units: GraphData = api.unitGraph(graph)
  const positions: Map<string, {x: number; y: number}> = api.layoutGraph(units)
  const view: GraphView = api.mountGraph(container, capture)
  view.refresh()
  view.dispose()
}

describe('inspect graph typings', () => {
  test('onNode receives Node with array family fields', () => {
    expect(typecheck).toMatchInlineSnapshot(`
      "
      no errors
      "
    `)
  })

  test('effector/inspector exposes graph capture and view types', () => {
    expect(typecheck).toMatchInlineSnapshot(`
      "
      no errors
      "
    `)
  })
})
