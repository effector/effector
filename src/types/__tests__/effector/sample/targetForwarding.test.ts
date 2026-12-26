/* eslint-disable no-unused-vars */
import {createStore, createEvent, createEffect, sample} from 'effector'

const typecheck = '{global}'

test('a target receives a more strict value type from a source [with clock] (should pass)', () => {
  const source = createStore({a: '', b: ''})
  const clock = createEvent()
  const target = createEvent<{a: string}>()

  sample({source, clock, target})

  expect(typecheck).toMatchInlineSnapshot(`
    "
    no errors
    "
  `)
})

test('a target receives a more strict value type from a source [without clock] (should pass)', () => {
  const source = createStore({a: '', b: ''})
  const target = createEvent<{a: string}>()

  sample({source, target})

  expect(typecheck).toMatchInlineSnapshot(`
    "
    no errors
    "
  `)
})

test('a target receives an equal value type from a source [with clock] (should pass)', () => {
  const source = createStore<{a: string; b?: string}>({a: '', b: ''})
  const clock = createEvent()
  const target = createEvent<{a: string; b?: string}>()

  sample({source, clock, target})

  expect(typecheck).toMatchInlineSnapshot(`
    "
    no errors
    "
  `)
})

test('a target receives an equal value type from a source [without clock] (should pass)', () => {
  const source = createStore<{a: string; b?: string}>({a: '', b: ''})
  const target = createEvent<{a: string; b?: string}>()

  sample({source, target})

  expect(typecheck).toMatchInlineSnapshot(`
    "
    no errors
    "
  `)
})

test('a target receives a more strict (or equal) value type from a mapping fn [with clock] (should pass)', () => {
  const source = createStore(null)
  const clock = createEvent()
  const fn = () => ({a: '', b: ''})
  const target = createEvent<{a: string}>()

  sample({source, clock, fn, target})

  expect(typecheck).toMatchInlineSnapshot(`
    "
    no errors
    "
  `)
})

test('a target receives a more strict (or equal) value type from a mapping fn [without clock] (should pass)', () => {
  const source = createStore(null)
  const fn = () => ({a: '', b: ''})
  const target = createEvent<{a: string}>()

  sample({source, fn, target})

  expect(typecheck).toMatchInlineSnapshot(`
    "
    no errors
    "
  `)
})

test('when a target receives a more loose value type from a source [with clock] (should fail)', () => {
  const source = createStore({a: ''})
  const clock = createEvent()
  const target = createEvent<{a: string; b: string}>()
  //@ts-expect-error
  sample({source, clock, target})

  expect(typecheck).toMatchInlineSnapshot(`
    "
    Type 'StoreWritable<{ a: string; }>' is not assignable to type 'Unit<{ a: string; b: string; }>'.
      Types of property '__' are incompatible.
        Property 'b' is missing in type '{ a: string; }' but required in type '{ a: string; b: string; }'.
    "
  `)
})

test('when a target receives a more loose value type from a source [without clock] (should fail)', () => {
  const source = createStore({a: ''})
  const target = createEvent<{a: string; b: string}>()
  //@ts-expect-error
  sample({source, target})

  expect(typecheck).toMatchInlineSnapshot(`
    "
    Type 'StoreWritable<{ a: string; }>' is not assignable to type 'Unit<{ a: string; b: string; }>'.
      Types of property '__' are incompatible.
        Property 'b' is missing in type '{ a: string; }' but required in type '{ a: string; b: string; }'.
    "
  `)
})

test('when a target receives a more loose value type from a mapping fn [with clock] (should fail)', () => {
  const source = createStore(null)
  const clock = createEvent()
  const fn = () => ({a: ''})
  const target = createEvent<{a: string; b: string}>()
  //@ts-expect-error
  sample({source, clock, fn, target})

  expect(typecheck).toMatchInlineSnapshot(`
    "
    Type '() => { a: string; }' is not assignable to type '() => { a: string; b: string; }'.
      Property 'b' is missing in type '{ a: string; }' but required in type '{ a: string; b: string; }'.
    "
  `)
})

test('when a target receives a more loose value type from a mapping fn [without clock] (should fail)', () => {
  const source = createStore(null)
  const fn = () => ({a: ''})
  const target = createEvent<{a: string; b: string}>()
  //@ts-expect-error
  sample({source, fn, target})

  expect(typecheck).toMatchInlineSnapshot(`
    "
    Type '() => { a: string; }' is not assignable to type '() => { a: string; b: string; }'.
      Property 'b' is missing in type '{ a: string; }' but required in type '{ a: string; b: string; }'.
    "
  `)
})

test('when nullable field passed to strict target [with clock] (should fail)', () => {
  const source = createStore<{foo: string; bar: string | null}>({
    foo: '',
    bar: null,
  })
  const clock = createStore<string | null>(null)
  const target = createEffect<{foo: string; bar: string}, void, Error>()
  //@ts-expect-error
  sample({source, clock, target})

  expect(typecheck).toMatchInlineSnapshot(`
    "
    Type 'StoreWritable<{ foo: string; bar: string | null; }>' is not assignable to type 'Unit<{ foo: string; bar: string; }>'.
      The types of '__.bar' are incompatible between these types.
        Type 'string | null' is not assignable to type 'string'.
          Type 'null' is not assignable to type 'string'.
    "
  `)
})

test('when nullable field passed to strict target [without clock] (should fail)', () => {
  const source = createStore<{foo: string; bar: string | null}>({
    foo: '',
    bar: null,
  })
  const target = createEffect<{foo: string; bar: string}, void, Error>()
  //@ts-expect-error
  sample({source, target})

  expect(typecheck).toMatchInlineSnapshot(`
    "
    Type 'StoreWritable<{ foo: string; bar: string | null; }>' is not assignable to type 'Unit<{ foo: string; bar: string; }>'.
      The types of '__.bar' are incompatible between these types.
        Type 'string | null' is not assignable to type 'string'.
          Type 'null' is not assignable to type 'string'.
    "
  `)
})

describe('edge case for {} type', () => {
  test('when a target receives a more loose value type from a source [with clock] (should fail)', () => {
    const source = createStore({})
    const clock = createEvent()
    const target = createEvent<{a: string; b: string}>()

    //@ts-expect-error
    sample({source, clock, target})

    expect(typecheck).toMatchInlineSnapshot(`
      "
      Type 'StoreWritable<{}>' is not assignable to type 'Unit<{ a: string; b: string; }>'.
        Types of property '__' are incompatible.
          Type '{}' is missing the following properties from type '{ a: string; b: string; }': a, b
      "
    `)
  })
  test('when a target receives a more loose value type from a source [without clock] (should fail)', () => {
    const source = createStore({})
    const target = createEvent<{a: string; b: string}>()
    //@ts-expect-error
    sample({source, target})

    expect(typecheck).toMatchInlineSnapshot(`
      "
      Type 'StoreWritable<{}>' is not assignable to type 'Unit<{ a: string; b: string; }>'.
        Types of property '__' are incompatible.
          Type '{}' is missing the following properties from type '{ a: string; b: string; }': a, b
      "
    `)
  })

  test('when a target receives a more loose value type from a mapping fn [with clock] (should fail)', () => {
    const source = createStore(null)
    const clock = createEvent()
    const fn = () => ({})
    const target = createEvent<{a: string; b: string}>()
    //@ts-expect-error
    sample({source, clock, fn, target})
    //@ts-expect-error
    sample({source, clock, fn: () => ({}), target})

    expect(typecheck).toMatchInlineSnapshot(`
      "
      Type '() => {}' is not assignable to type '() => { a: string; b: string; }'.
        Type '{}' is missing the following properties from type '{ a: string; b: string; }': a, b
      Type '{}' is missing the following properties from type '{ a: string; b: string; }': a, b
      "
    `)
  })

  test('when a target receives a more loose value type from a mapping fn [without clock] (should fail)', () => {
    const source = createStore(null)
    const fn = () => ({})
    const target = createEvent<{a: string; b: string}>()
    //@ts-expect-error
    sample({source, fn, target})

    expect(typecheck).toMatchInlineSnapshot(`
      "
      Type '() => {}' is not assignable to type '() => { a: string; b: string; }'.
        Type '{}' is missing the following properties from type '{ a: string; b: string; }': a, b
      "
    `)
  })
})

test('a void target accepts an inline clock array with mixed payloads', () => {
  const fx = createEffect(async () => 1)
  const tick = createEvent()
  const target = createEvent()

  sample({clock: [fx.done, tick], target})

  expect(typecheck).toMatchInlineSnapshot(`
    "
    no errors
    "
  `)
})

test('every inline target must accept the mapped clock value', () => {
  const num = createEvent<number>()
  const either = createEvent<string | number>()

  //@ts-expect-error
  sample({clock: num, fn: x => String(x), target: [either, num]})

  expect(typecheck).toMatchInlineSnapshot(`
    "
    Type 'string' is not assignable to type 'number'.
    Type 'EventCallable<number>' is not assignable to type 'Unit<string>'.
      Types of property '__' are incompatible.
        Type 'number' is not assignable to type 'string'.
    "
  `)
})

test('a positional callback receives the union of clock payloads', () => {
  const num = createEvent<number>()
  const text = createEvent<string>()
  function check(clock: typeof num | typeof text) {
    sample(num, clock, (value, tick) => {
      const payload: number | string = tick
      return String(payload) + value
    })
  }

  expect(typecheck).toMatchInlineSnapshot(`
    "
    no errors
    "
  `)
})
