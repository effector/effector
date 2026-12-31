import {inspect} from 'effector/inspect'

function isUnit({kind}) {
  return kind === 'store' || kind === 'event' || kind === 'effect'
}

// Trace entries run backwards from the computation. Skip intermediate steps
// such as `on` and `map` to connect the nearest two units.
export function mountGraph(container, scope) {
  const units = new Map()
  const pending = []
  let selected
  let queued = false
  let disposed = false

  function unit({id, name, kind}) {
    if (!units.has(id)) {
      units.set(id, {
        label: `${name || kind} (${kind} #${id})`,
        inputs: new Set(),
        outputs: new Set(),
      })
      pending.push(id)
    }
    return units.get(id)
  }

  const picker = document.createElement('select')
  picker.setAttribute('aria-label', 'Inspect unit')
  picker.onchange = () => {
    selected = picker.value
    render()
  }
  const graph = document.createElement('div')
  graph.setAttribute('aria-live', 'polite')
  graph.textContent = 'Waiting for an update…'
  container.replaceChildren(picker, graph)

  function neighbors(ids, title) {
    const column = document.createElement('section')
    const heading = document.createElement('h3')
    heading.textContent = title
    column.append(heading)
    if (!ids.size) column.append('None observed')
    for (const id of ids) {
      const button = document.createElement('button')
      button.textContent = units.get(id).label
      button.onclick = () => {
        selected = id
        render()
        picker.focus()
      }
      column.append(button)
    }
    return column
  }

  function render() {
    queued = false
    if (disposed) return
    for (const id of pending) {
      picker.add(new Option(units.get(id).label, id))
    }
    pending.length = 0
    picker.value = selected
    const {inputs, outputs} = units.get(selected)
    graph.replaceChildren(
      neighbors(inputs, 'Triggered by →'),
      neighbors(outputs, '→ Triggers'),
    )
  }

  const unsubscribe = inspect({
    scope,
    trace: true,
    fn(message) {
      if (message.type !== 'update' || !isUnit(message)) return
      const target = unit(message)
      const source = message.trace?.find(isUnit)
      const newEdge = source && !target.inputs.has(source.id)
      if (newEdge) {
        unit(source).outputs.add(message.id)
        target.inputs.add(source.id)
      }
      if (!selected) selected = message.id
      if (!queued && (newEdge || pending.length)) {
        queued = true
        queueMicrotask(render)
      }
    },
  })
  return () => {
    disposed = true
    unsubscribe()
    units.clear()
    container.replaceChildren()
  }
}
