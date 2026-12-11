import {
  evaluateBudgets,
  PERF_BUDGETS,
  PERF_METRICS,
  resolveBudgets,
  resolveEnforce,
  resolveRatioMultiplier,
  type BudgetTable,
  type PerfRow,
  type PerfRound,
} from '../perfConfig'

function makeRound(ratio: number): PerfRound {
  return {controlMs: 5, workloadMs: 5 * ratio, ratio}
}

function makeRow(
  name: PerfRow['name'],
  ratio: number,
  overrides: Partial<PerfRow> = {},
): PerfRow {
  return {
    name,
    iterations: 1000,
    controlMedianMs: 5,
    workloadMedianMs: 50,
    ratio,
    rounds: [makeRound(ratio)],
    ...overrides,
  }
}

describe('resolveBudgets', () => {
  test('has a positive budget for every metric on every device tag', () => {
    for (const tag of Object.keys(PERF_BUDGETS)) {
      const budgets = resolveBudgets(tag)
      for (const metric of PERF_METRICS) {
        expect(typeof budgets[metric]).toBe('number')
        expect(budgets[metric]).toBeGreaterThan(0)
      }
    }
  })

  test('returns a copy instead of the shared table', () => {
    const original = PERF_BUDGETS.ios.eventStore
    const budgets = resolveBudgets('ios')
    budgets.eventStore = 1
    expect(PERF_BUDGETS.ios.eventStore).toBe(original)
  })

  test('fails loudly for an unknown device tag', () => {
    expect(() => resolveBudgets('windows-phone')).toThrow(
      /no performance budget configured for device tag "windows-phone"/,
    )
  })
})

describe('resolveRatioMultiplier', () => {
  test('defaults to 1 when unset or blank', () => {
    expect(resolveRatioMultiplier(undefined)).toBe(1)
    expect(resolveRatioMultiplier('')).toBe(1)
    expect(resolveRatioMultiplier('   ')).toBe(1)
  })

  test('parses positive numbers', () => {
    expect(resolveRatioMultiplier('2')).toBe(2)
    expect(resolveRatioMultiplier('0.5')).toBe(0.5)
  })

  test('rejects invalid values instead of silently falling back', () => {
    for (const raw of ['abc', '0', '-1', 'Infinity']) {
      expect(() => resolveRatioMultiplier(raw)).toThrow(
        /PERF_RATIO_MULTIPLIER must be a positive number/,
      )
    }
  })
})

describe('resolveEnforce', () => {
  test('defaults to enforcement when unset or blank', () => {
    expect(resolveEnforce(undefined)).toBe(true)
    expect(resolveEnforce('')).toBe(true)
    expect(resolveEnforce('   ')).toBe(true)
  })

  test('parses explicit boolean values', () => {
    for (const raw of ['true', 'TRUE', '1']) {
      expect(resolveEnforce(raw)).toBe(true)
    }
    for (const raw of ['false', 'FALSE', '0']) {
      expect(resolveEnforce(raw)).toBe(false)
    }
  })

  test('rejects invalid values instead of silently falling back', () => {
    expect(() => resolveEnforce('yes')).toThrow(
      /PERF_ENFORCE must be "true" or "false"/,
    )
  })
})

describe('evaluateBudgets', () => {
  const budgets: BudgetTable = {
    eventStore: 100,
    combine: 200,
    arrayReplace: 150,
  }

  test('passes rows below budget', () => {
    const {rows, failures} = evaluateBudgets(
      [
        makeRow('eventStore', 50),
        makeRow('combine', 150),
        makeRow('arrayReplace', 120),
      ],
      budgets,
    )
    expect(failures).toEqual([])
    expect(rows.map(row => row.status)).toEqual(['pass', 'pass', 'pass'])
    expect(rows.map(row => row.effectiveBudget)).toEqual([100, 200, 150])
  })

  test('passes a row exactly at its budget (boundary)', () => {
    const {failures} = evaluateBudgets([makeRow('eventStore', 100)], budgets)
    expect(failures).toEqual([])
  })

  test('fails rows above budget and reports metric, ratio and budget', () => {
    const {rows, failures} = evaluateBudgets(
      [makeRow('eventStore', 50), makeRow('combine', 200.5)],
      budgets,
    )
    expect(failures).toHaveLength(1)
    expect(failures[0]).toMatchObject({
      name: 'combine',
      ratio: 200.5,
      effectiveBudget: 200,
      status: 'fail',
    })
    expect(rows.map(row => row.status)).toEqual(['pass', 'fail'])
  })

  test('applies the multiplier to every budget', () => {
    const {rows, failures} = evaluateBudgets(
      [makeRow('eventStore', 60), makeRow('combine', 60)],
      budgets,
      0.5,
    )
    expect(rows.map(row => row.effectiveBudget)).toEqual([50, 100])
    expect(failures.map(row => row.name)).toEqual(['eventStore'])
  })

  test('computes microseconds per operation from the median workload', () => {
    const {rows} = evaluateBudgets(
      [makeRow('eventStore', 10, {iterations: 1000, workloadMedianMs: 50})],
      budgets,
    )
    expect(rows[0].usPerOperation).toBe(50)
  })

  test('throws when a budget is missing for a measured metric', () => {
    const incomplete = {eventStore: 100, combine: 200} as BudgetTable
    expect(() =>
      evaluateBudgets([makeRow('arrayReplace', 1)], incomplete),
    ).toThrow(/no budget for metric "arrayReplace"/)
  })

  test('rejects non-positive multipliers', () => {
    expect(() =>
      evaluateBudgets([makeRow('eventStore', 1)], budgets, 0),
    ).toThrow(/ratio multiplier must be a positive number/)
  })
})

describe('row validation', () => {
  const budgets: BudgetTable = {
    eventStore: 100,
    combine: 200,
    arrayReplace: 150,
  }

  const invalidCases: Array<{
    label: string
    row: PerfRow
    expected: RegExp
  }> = [
    {
      label: 'zero iterations',
      row: makeRow('eventStore', 1, {iterations: 0}),
      expected: /iterations must be a positive integer/,
    },
    {
      label: 'negative iterations',
      row: makeRow('eventStore', 1, {iterations: -1}),
      expected: /iterations must be a positive integer/,
    },
    {
      label: 'fractional iterations',
      row: makeRow('eventStore', 1, {iterations: 1.5}),
      expected: /iterations must be a positive integer/,
    },
    {
      label: 'zero control median',
      row: makeRow('eventStore', 1, {controlMedianMs: 0}),
      expected: /controlMedianMs must be a finite positive number/,
    },
    {
      label: 'negative control median',
      row: makeRow('eventStore', 1, {controlMedianMs: -1}),
      expected: /controlMedianMs must be a finite positive number/,
    },
    {
      label: 'NaN control median',
      row: makeRow('eventStore', 1, {controlMedianMs: NaN}),
      expected: /controlMedianMs must be a finite positive number/,
    },
    {
      label: 'infinite control median',
      row: makeRow('eventStore', 1, {controlMedianMs: Infinity}),
      expected: /controlMedianMs must be a finite positive number/,
    },
    {
      label: 'negative workload median',
      row: makeRow('eventStore', 1, {workloadMedianMs: -1}),
      expected: /workloadMedianMs must be a finite non-negative number/,
    },
    {
      label: 'NaN workload median',
      row: makeRow('eventStore', 1, {workloadMedianMs: NaN}),
      expected: /workloadMedianMs must be a finite non-negative number/,
    },
    {
      label: 'infinite workload median',
      row: makeRow('eventStore', 1, {workloadMedianMs: Infinity}),
      expected: /workloadMedianMs must be a finite non-negative number/,
    },
    {
      label: 'zero ratio',
      row: makeRow('eventStore', 0),
      expected: /ratio must be a finite positive number/,
    },
    {
      label: 'negative ratio',
      row: makeRow('eventStore', -1),
      expected: /ratio must be a finite positive number/,
    },
    {
      label: 'NaN ratio',
      row: makeRow('eventStore', NaN),
      expected: /ratio must be a finite positive number/,
    },
    {
      label: 'infinite ratio',
      row: makeRow('eventStore', Infinity),
      expected: /ratio must be a finite positive number/,
    },
    {
      label: 'missing rounds',
      row: makeRow('eventStore', 1, {
        rounds: undefined as unknown as PerfRound[],
      }),
      expected: /rounds must be a non-empty array/,
    },
    {
      label: 'empty rounds',
      row: makeRow('eventStore', 1, {rounds: []}),
      expected: /rounds must be a non-empty array/,
    },
    {
      label: 'invalid round control',
      row: makeRow('eventStore', 1, {
        rounds: [{controlMs: 0, workloadMs: 1, ratio: 1}],
      }),
      expected: /round 0: controlMs must be a finite positive number/,
    },
    {
      label: 'invalid round workload',
      row: makeRow('eventStore', 1, {
        rounds: [{controlMs: 1, workloadMs: -1, ratio: 1}],
      }),
      expected: /round 0: workloadMs must be a finite non-negative number/,
    },
    {
      label: 'invalid round ratio',
      row: makeRow('eventStore', 1, {
        rounds: [{controlMs: 1, workloadMs: 1, ratio: 0}],
      }),
      expected: /round 0: ratio must be a finite positive number/,
    },
  ]

  test.each(invalidCases)('rejects $label', ({row, expected}) => {
    expect(() => evaluateBudgets([row], budgets)).toThrow(expected)
  })

  test('a negative ratio cannot be reported as a budget pass', () => {
    expect(() => evaluateBudgets([makeRow('eventStore', -1)], budgets)).toThrow(
      /ratio must be a finite positive number/,
    )
  })
})
