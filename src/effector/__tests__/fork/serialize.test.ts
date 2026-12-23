import {
  Scope,
  createStore,
  createEvent,
  createDomain,
  allSettled,
  combine,
  fork,
  hydrate,
  serialize,
  sample,
  createEffect,
  attach,
} from 'effector'
import {argumentHistory, muteErrors} from 'effector/fixtures'

muteErrors(['onlyChanges', 'fork(domain)', 'hydrate(domain'])

it('serialize stores to object of sid as keys', () => {
  const $a = createStore('value', {sid: 'a'})
  const $b = createStore([], {sid: 'b'})
  const $c = createStore(null as null | number, {sid: 'c'})
  const $d = createStore(false, {sid: 'd'})

  const scope = fork({
    values: [
      [$a, 'value2'],
      [$b, []],
      [$c, 0],
      [$d, true],
    ],
  })
  expect(serialize(scope)).toEqual({
    a: 'value2',
    b: [],
    c: 0,
    d: true,
  })
})

it('serialize stores with ignore parameter', () => {
  const $a = createStore('value', {sid: 'a'})
  const $b = createStore([], {sid: 'b'})
  const $c = createStore(null as null | number, {sid: 'c'})
  const $d = createStore(false, {sid: 'd'})

  const scope = fork({
    values: [
      [$a, 'value2'],
      [$b, []],
      [$c, 0],
      [$d, true],
    ],
  })
  expect(serialize(scope, {ignore: [$b, $d]})).toEqual({
    a: 'value2',
    c: 0,
  })
})

test('serialize: ignore', async () => {
  const inc = createEvent()
  const $a = createStore(0, {sid: 'a', serialize: 'ignore'})
  const $b = createStore(0, {sid: 'b'})
  $a.on(inc, x => x + 1)
  $b.on(inc, x => x + 1)

  const scope = fork()

  await allSettled(inc, {scope})

  expect(serialize(scope)).toEqual({b: 1})
})

test('serialize: ignore with fork(values)', async () => {
  const inc = createEvent()
  const $a = createStore(0, {sid: 'a', serialize: 'ignore'})
  const $b = createStore(0, {sid: 'b'})
  $a.on(inc, x => x + 1)
  $b.on(inc, x => x + 1)

  const scope = fork({
    values: [[$a, 100]],
  })

  await allSettled(inc, {scope})

  expect(serialize(scope)).toEqual({b: 1})
})

test('serialize: ignore with fork(values) for unchanged stores', async () => {
  const $a = createStore(0, {sid: 'a', serialize: 'ignore'})

  const scope = fork({
    values: [[$a, 1]],
  })

  expect(serialize(scope)).toStrictEqual({})
})

describe('serialize: custom', () => {
  test('base case', async () => {
    expect.assertions(4)
    let currentScope: Scope
    const aToStr = (v: number) => `${v}`
    const inc = createEvent()
    const $a = createStore(0, {
      sid: 'a',
      serialize: {
        write: value => {
          expect(currentScope.getState($a)).toEqual(value)
          return aToStr(value)
        },
        read: json => {
          expect(aToStr(currentScope.getState($a))).toEqual(json)
          return Number(json)
        },
      },
    })
    const $b = createStore(0, {sid: 'b'})
    $a.on(inc, x => x + 1)
    $b.on(inc, x => x + 1)

    const scope = fork()

    await allSettled(inc, {scope})

    currentScope = scope
    const values = serialize(scope)

    expect(values).toEqual({a: '1', b: 1})

    const clientScope = fork({
      values,
    })
    expect(clientScope.getState($a)).toEqual(1)
  })

  test('Map usecase', () => {
    const $map = createStore(new Map<number, number>(), {
      sid: 'map',
      serialize: {
        write: map => [...map.entries()],
        read: jsonMap => new Map(jsonMap),
      },
    })

    const scope = fork()

    allSettled($map, {scope, params: new Map().set(1, 2).set(2, 3)})

    const values = serialize(scope)

    expect(values).toEqual({
      map: [...new Map().set(1, 2).set(2, 3)],
    })

    const clientScope = fork({
      values,
    })

    expect(clientScope.getState($map)).toEqual(new Map().set(1, 2).set(2, 3))
  })

  test('hydrate case', () => {
    const domain = createDomain()
    const $map = domain.createStore(new Map<number, number>(), {
      sid: 'map',
      serialize: {
        write: map => [...map.entries()],
        read: jsonMap => new Map(jsonMap),
      },
    })

    const scope = fork(domain)

    allSettled($map, {scope, params: new Map().set(1, 2).set(2, 3)})

    const values = serialize(scope)

    expect(values).toEqual({
      map: [...new Map().set(1, 2).set(2, 3)],
    })

    const clientScope = fork(domain)

    hydrate(clientScope, {values})

    expect(clientScope.getState($map)).toEqual(new Map().set(1, 2).set(2, 3))
  })
  test('does not affect normal ref initialization', () => {
    const parser = jest.fn()
    const up = createEvent()
    const $a = createStore(0, {
      serialize: {
        write: value => {
          return `${value}`
        },
        read: _json => {
          parser()
          return 42
        },
      },
    }).on(up, s => s + 1)

    const scopeA = fork()
    allSettled(up, {scope: scopeA})
    expect(scopeA.getState($a)).toEqual(1)

    const scopeB = fork({
      values: [[$a, 6]],
    })
    allSettled(up, {scope: scopeB})
    expect(scopeB.getState($a)).toEqual(7)

    expect(parser).toHaveBeenCalledTimes(0)
  })

  describe('fork(values) for unchanged stores', () => {
    const createMapStore = () =>
      createStore(new Map<number, number>(), {
        sid: 'map',
        serialize: {
          write: map => [...map.entries()],
          read: jsonMap => new Map(jsonMap),
        },
      })
    const value = new Map([[1, 2]])

    test('values as tuple list', () => {
      const $map = createMapStore()
      const scope = fork({values: [[$map, value]]})

      expect(serialize(scope)).toEqual({map: [[1, 2]]})
      expect(scope.getState($map)).toBe(value)
      expect(serialize(scope)).toEqual({map: [[1, 2]]})
    })

    test('values as Map', () => {
      const $map = createMapStore()
      const scope = fork({values: new Map([[$map, value]])})

      expect(serialize(scope)).toEqual({map: [[1, 2]]})
    })

    test('result can be passed to another scope', () => {
      const $map = createMapStore()
      const values = serialize(fork({values: [[$map, value]]}))
      const clientScope = fork({values: JSON.parse(JSON.stringify(values))})

      expect(clientScope.getState($map)).toEqual(value)
    })

    test('already serialized values are not written twice', () => {
      const $map = createMapStore()
      const scope = fork({values: {map: [[1, 2]]}})

      expect(serialize(scope)).toEqual({map: [[1, 2]]})
    })
  })
})

it('serialize stores in nested domain', () => {
  const app = createDomain()
  const first = app.createDomain()
  const second = app.createDomain()
  const third = second.createDomain()
  const $a = first.createStore('value', {sid: 'a'})
  const $b = second.createStore([], {sid: 'b'})
  const $c = third.createStore(null as null | number, {sid: 'c'})
  const $d = app.createStore(false, {sid: 'd'})

  const scope = fork(app, {
    values: [
      [$a, 'value2'],
      [$b, []],
      [$c, 0],
      [$d, true],
    ],
  })
  expect(serialize(scope, {ignore: [$d, $a]})).toEqual({
    b: [],
    c: 0,
  })
})

describe('onlyChanges: true', () => {
  it('avoid serializing combined stores when they are not changed', async () => {
    const newMessage = createEvent()
    const messages = createStore(0, {sid: 'messages'}).on(
      newMessage,
      x => x + 1,
    )
    const stats = combine({messages})
    const scope = fork()
    expect(serialize(scope)).toEqual({})
    await allSettled(newMessage, {scope})
    expect(serialize(scope)).toEqual({messages: 1})
  })
  it('skip unchanged objects', async () => {
    const newMessage = createEvent()
    const messages = createStore(0, {sid: 'messages'}).on(
      newMessage,
      x => x + 1,
    )
    const scope = fork()
    expect(serialize(scope)).toEqual({})
    await allSettled(newMessage, {scope})
    expect(serialize(scope)).toEqual({messages: 1})
  })

  it('keep store in serialization when it returns to default state', async () => {
    const newMessage = createEvent()
    const resetMessages = createEvent()
    const messages = createStore(0, {sid: 'messages'})
      .on(newMessage, x => x + 1)
      .reset(resetMessages)
    const scope = fork()
    await allSettled(newMessage, {scope})
    await allSettled(resetMessages, {scope})
    expect(serialize(scope)).toEqual({messages: 0})
  })
  it('keep store in serialization when it filled with fork values', async () => {
    const newMessage = createEvent()
    const resetMessages = createEvent()
    const messages = createStore(0, {sid: 'messages'})
      .on(newMessage, x => x + 1)
      .reset(resetMessages)
    const scope = fork({
      values: [[messages, 1]],
    })
    expect(serialize(scope)).toEqual({messages: 1})
    await allSettled(resetMessages, {scope})
    expect(serialize(scope)).toEqual({messages: 0})
  })
  it('keep store in serialization when it filled with hydrate values', async () => {
    const app = createDomain()
    const newMessage = app.createEvent()
    const resetMessages = app.createEvent()
    const messages = app
      .createStore(0, {sid: 'messages'})
      .on(newMessage, x => x + 1)
      .reset(resetMessages)
    const scope = fork(app)
    hydrate(scope, {
      values: [[messages, 0]],
    })
    expect(serialize(scope)).toEqual({messages: 0})
    await allSettled(newMessage, {scope})
    expect(serialize(scope)).toEqual({messages: 1})
  })

  describe('serializing combine', () => {
    it('should not serialize combine in default case', async () => {
      const trigger = createEvent()
      const foo = createStore(0, {sid: 'foo'}).on(trigger, x => x + 1)
      const bar = createStore(0, {sid: 'bar'}).on(trigger, x => x + 1)
      const combined = combine({foo, bar})
      const scope = fork()
      await allSettled(trigger, {scope})
      expect(serialize(scope)).toEqual({foo: 1, bar: 1})
    })
    describe('don`t reuse values from user', () => {
      test('with sample (more convenient)', async () => {
        const triggerA = createEvent()
        const triggerB = createEvent()
        const foo = createStore(0, {sid: 'foo'})
        const bar = createStore(0, {sid: 'bar'}).on(triggerB, x => x + 10)
        const combined = createStore({foo: 0, bar: 0}).on(
          combine({foo, bar}),
          (_, x) => x,
        )
        sample({
          clock: triggerA,
          source: combined,
          target: combined,
          fn: ({foo, bar}) => ({
            foo: foo + 1,
            bar: bar + 1,
          }),
        })

        const sid = String(combined.sid)

        const scope = fork()
        await allSettled(triggerA, {scope})
        expect(serialize(scope)).toEqual({[sid]: {foo: 1, bar: 1}})
        await allSettled(triggerB, {scope})
        expect(serialize(scope)).toEqual({bar: 10, [sid]: {foo: 0, bar: 10}})
        await allSettled(triggerA, {scope})
        expect(serialize(scope)).toEqual({bar: 10, [sid]: {foo: 1, bar: 11}})
        await allSettled(triggerB, {scope})
        expect(serialize(scope)).toEqual({bar: 20, [sid]: {foo: 0, bar: 20}})
      })
      test('with on (less convenient)', async () => {
        const warn = jest.spyOn(console, 'error').mockImplementation(() => {})
        const triggerA = createEvent()
        const triggerB = createEvent()
        const foo = createStore(0, {sid: 'foo'})
        const bar = createStore(0, {sid: 'bar'}).on(triggerB, x => x + 10)
        const combined = createStore({foo: 0, bar: 0}).on(
          combine({foo, bar}),
          (_, x) => x,
        )
        combined.on(triggerA, ({foo, bar}) => ({
          foo: foo + 1,
          bar: bar + 1,
        }))
        warn.mockRestore()

        const sid = String(combined.sid)

        const scope = fork()
        await allSettled(triggerA, {scope})
        expect(serialize(scope)).toEqual({[sid]: {foo: 1, bar: 1}})
        await allSettled(triggerB, {scope})
        expect(serialize(scope)).toEqual({bar: 10, [sid]: {foo: 0, bar: 10}})
        await allSettled(triggerA, {scope})
        expect(serialize(scope)).toEqual({bar: 10, [sid]: {foo: 1, bar: 11}})
        await allSettled(triggerB, {scope})
        expect(serialize(scope)).toEqual({bar: 20, [sid]: {foo: 0, bar: 20}})
      })
    })
  })

  test('serialize: ignore', async () => {
    const app = createDomain()
    const inc = app.createEvent()
    const $a = app.createStore(0, {sid: 'a', serialize: 'ignore'})
    const $b = app.createStore(0, {sid: 'b'})
    $a.on(inc, x => x + 1)
    $b.on(inc, x => x + 1)

    const scope = fork(app)

    await allSettled(inc, {scope})

    expect(serialize(scope, {onlyChanges: false})).toEqual({b: 1})
  })
})

describe('onlyChanges: false', () => {
  it('avoid serializing combined stores when they are not changed', async () => {
    const app = createDomain()
    const newMessage = app.createEvent()
    const messages = app
      .createStore(0, {sid: 'messages'})
      .on(newMessage, x => x + 1)
    const stats = combine({messages})
    const scope = fork(app)
    expect(serialize(scope, {onlyChanges: false})).toEqual({messages: 0})
    await allSettled(newMessage, {scope})
    expect(serialize(scope, {onlyChanges: false})).toEqual({messages: 1})
  })
  it('keep unchanged objects', async () => {
    const app = createDomain()
    const newMessage = app.createEvent()
    const messages = app
      .createStore(0, {sid: 'messages'})
      .on(newMessage, x => x + 1)
    const scope = fork(app)
    expect(serialize(scope, {onlyChanges: false})).toEqual({messages: 0})
    await allSettled(newMessage, {scope})
    expect(serialize(scope, {onlyChanges: false})).toEqual({messages: 1})
  })

  it('keep store in serialization when it returns to default state', async () => {
    const app = createDomain()
    const newMessage = app.createEvent()
    const resetMessages = app.createEvent()
    const messages = app
      .createStore(0, {sid: 'messages'})
      .on(newMessage, x => x + 1)
      .reset(resetMessages)
    const scope = fork(app)
    await allSettled(newMessage, {scope})
    await allSettled(resetMessages, {scope})
    expect(serialize(scope, {onlyChanges: false})).toEqual({messages: 0})
  })
  it('keep store in serialization when it filled with fork values', async () => {
    const app = createDomain()
    const newMessage = app.createEvent()
    const resetMessages = app.createEvent()
    const messages = app
      .createStore(0, {sid: 'messages'})
      .on(newMessage, x => x + 1)
      .reset(resetMessages)
    const scope = fork(app, {
      values: [[messages, 1]],
    })
    expect(serialize(scope, {onlyChanges: false})).toEqual({messages: 1})
    await allSettled(resetMessages, {scope})
    expect(serialize(scope, {onlyChanges: false})).toEqual({messages: 0})
  })
  it('keep store in serialization when it filled with hydrate values', async () => {
    const app = createDomain()
    const newMessage = app.createEvent()
    const resetMessages = app.createEvent()
    const messages = app
      .createStore(0, {sid: 'messages'})
      .on(newMessage, x => x + 1)
      .reset(resetMessages)
    const scope = fork(app)
    hydrate(scope, {
      values: [[messages, 0]],
    })
    expect(serialize(scope, {onlyChanges: false})).toEqual({messages: 0})
    await allSettled(newMessage, {scope})
    expect(serialize(scope, {onlyChanges: false})).toEqual({messages: 1})
  })

  describe('serializing combine', () => {
    it('should not serialize combine in default case', async () => {
      const app = createDomain()
      const trigger = app.createEvent()
      const foo = app.createStore(0, {sid: 'foo'}).on(trigger, x => x + 1)
      const bar = app.createStore(0, {sid: 'bar'}).on(trigger, x => x + 1)
      const combined = combine({foo, bar})
      const scope = fork(app)
      await allSettled(trigger, {scope})
      expect(serialize(scope, {onlyChanges: false})).toEqual({foo: 1, bar: 1})
    })
    describe('don`t reuse values from user', () => {
      test('with sample (more convenient)', async () => {
        const app = createDomain()
        const triggerA = app.createEvent()
        const triggerB = app.createEvent()
        const foo = app.createStore(0, {sid: 'foo'})
        const bar = app.createStore(0, {sid: 'bar'}).on(triggerB, x => x + 10)
        const combined = createStore({foo: 0, bar: 0}).on(
          combine({foo, bar}),
          (_, x) => x,
        )
        sample({
          clock: triggerA,
          source: combined,
          target: combined,
          fn: ({foo, bar}) => ({
            foo: foo + 1,
            bar: bar + 1,
          }),
        })

        const sid = String(combined.sid)

        const scope = fork(app)
        await allSettled(triggerA, {scope})
        expect(serialize(scope, {onlyChanges: false})).toEqual({
          foo: 0,
          bar: 0,
          [sid]: {foo: 1, bar: 1},
        })
        await allSettled(triggerB, {scope})
        expect(serialize(scope, {onlyChanges: false})).toEqual({
          foo: 0,
          bar: 10,
          [sid]: {foo: 0, bar: 10},
        })
        await allSettled(triggerA, {scope})
        expect(serialize(scope, {onlyChanges: false})).toEqual({
          foo: 0,
          bar: 10,
          [sid]: {foo: 1, bar: 11},
        })
        await allSettled(triggerB, {scope})
        expect(serialize(scope, {onlyChanges: false})).toEqual({
          foo: 0,
          bar: 20,
          [sid]: {foo: 0, bar: 20},
        })
      })
      test('with on (less convenient)', async () => {
        const warn = jest.spyOn(console, 'error').mockImplementation(() => {})
        const app = createDomain()
        const triggerA = app.createEvent()
        const triggerB = app.createEvent()
        const foo = app.createStore(0, {sid: 'foo'})
        const bar = app.createStore(0, {sid: 'bar'}).on(triggerB, x => x + 10)
        const combined = createStore({foo: 0, bar: 0}).on(
          combine({foo, bar}),
          (_, x) => x,
        )
        combined.on(triggerA, ({foo, bar}) => ({
          foo: foo + 1,
          bar: bar + 1,
        }))
        warn.mockRestore()

        const sid = String(combined.sid)

        const scope = fork(app)
        await allSettled(triggerA, {scope})
        expect(serialize(scope, {onlyChanges: false})).toEqual({
          foo: 0,
          bar: 0,
          [sid]: {foo: 1, bar: 1},
        })
        await allSettled(triggerB, {scope})
        expect(serialize(scope, {onlyChanges: false})).toEqual({
          foo: 0,
          bar: 10,
          [sid]: {foo: 0, bar: 10},
        })
        await allSettled(triggerA, {scope})
        expect(serialize(scope, {onlyChanges: false})).toEqual({
          foo: 0,
          bar: 10,
          [sid]: {foo: 1, bar: 11},
        })
        await allSettled(triggerB, {scope})
        expect(serialize(scope, {onlyChanges: false})).toEqual({
          foo: 0,
          bar: 20,
          [sid]: {foo: 0, bar: 20},
        })
      })
    })
  })
})

test('onlyChanges: false supported only in domain-based scopes', () => {
  const scope = fork()
  expect(() => {
    serialize(scope, {onlyChanges: false})
  }).toThrowErrorMatchingInlineSnapshot(`"scope should be created from domain"`)
})

describe('serialize: missing sids', () => {
  const consoleError = console.error
  beforeEach(() => {
    console.error = jest.fn()
  })

  afterEach(() => {
    console.error = consoleError
  })

  test('serialize: warns about missing sids', () => {
    // forcing missing sid
    // equals to situation, if user forgot to configure babel-plugin
    // or did not install the sid manually
    const $store = createStore('value', {sid: ''})
    const $storeB = createStore('value', {sid: ''})

    const scope = fork()

    allSettled($store, {scope, params: 'scope value'})
    allSettled($storeB, {scope, params: 'scope value'})

    const result = serialize(scope)
    expect(result).toEqual({})
    expect(scope.getState($store)).toEqual('scope value')

    expect(argumentHistory(console.error as any)).toMatchInlineSnapshot(`
      Array [
        "serialize: One or more stores dont have sids, their values are omitted",
        [Error: $store at /src/effector/__tests__/fork/serialize.test.ts: store should have sid or \`serialize: ignore\`],
        [Error: $storeB at /src/effector/__tests__/fork/serialize.test.ts: store should have sid or \`serialize: ignore\`],
      ]
    `)
  })
  test('serialize: throws if duplicated sids', () => {
    const a = createStore(0, {sid: 'sameSid'})
    const b = createStore(0, {sid: 'sameSid'})

    const scope = fork({
      values: [
        [a, 1],
        [b, 1],
      ],
    })

    expect(() => serialize(scope)).toThrowErrorMatchingInlineSnapshot(
      `"duplicate sid found in this scope"`,
    )
  })
  test('serialize: doesn not warn, if no sid is missing', () => {
    const $store = createStore('value')

    const scope = fork()

    allSettled($store, {scope, params: 'scope value'})

    const result = serialize(scope)
    expect(result).toEqual({
      [$store.sid as string]: 'scope value',
    })
    expect(scope.getState($store)).toEqual('scope value')
    expect(console.error).toHaveBeenCalledTimes(0)
  })
  test('serialize: doesn not warn on mapped or combined stores', () => {
    const $store = createStore('value')
    const $mapped = $store.map(s => s)
    // combined stores have sids, but not used in serialize
    // this trick is needed to hide combine call from plugin
    const $combine = {_: combine}._($store, $mapped, (_, m) => m)

    const scope = fork()

    allSettled($store, {scope, params: 'scope value'})

    const result = serialize(scope)
    expect($combine.sid).toEqual(null)
    expect(scope.getState($store)).toEqual('scope value')
    expect(scope.getState($combine)).toEqual('scope value')
    expect(result).toEqual({
      [$store.sid as string]: 'scope value',
    })
    expect(console.error).toHaveBeenCalledTimes(0)
  })
  test('serialize: does not warn on internal store changes', async () => {
    const sleep = (p: number) => new Promise(r => setTimeout(r, p))
    const sleepFx = createEffect(sleep)
    const $sleep = createStore(1)
    const sleepAttachedFx = attach({
      source: $sleep,
      effect: sleep,
    })
    const start = createEvent<number>()

    sample({
      clock: start,
      target: [sleepFx, sleepAttachedFx],
    })

    const scope = fork()

    await allSettled(start, {scope, params: 1})

    const result = serialize(scope)
    expect(result).toMatchObject({})
    expect(console.error).toHaveBeenCalledTimes(0)
  })
})
