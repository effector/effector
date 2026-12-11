export type PerfMetric = 'eventStore' | 'combine' | 'arrayReplace'

export type PerfRound = {
  controlMs: number
  workloadMs: number
  ratio: number
}

export type PerfRow = {
  name: PerfMetric
  iterations: number
  controlMedianMs: number
  workloadMedianMs: number
  ratio: number
  rounds: PerfRound[]
}

export type PerfIntegrity = {
  eventSeq: number
  eventState: number
  eventSeen: number
  eventControlCount: number
  eventControlChecksum: number
  combineSeq: number
  combineState: number
  combineSeen: number
  combineControlCount: number
  combineControlChecksum: number
  arraySeq: number
  arrayState: number
  arraySeen: number
  arrayControlCount: number
  arrayControlChecksum: number
}

export type PerfReport = {
  rows: PerfRow[]
  integrity: PerfIntegrity
}

export type BudgetTable = Record<PerfMetric, number>

export type EvaluatedPerfRow = PerfRow & {
  usPerOperation: number
  effectiveBudget: number
  status: 'pass' | 'fail'
}

export const PERF_METRICS: PerfMetric[] = [
  'eventStore',
  'combine',
  'arrayReplace',
]

// Ratios are normalized by a plain-JS control workload measured in the same
// browser session, which largely cancels device-speed differences; engine and
// JIT differences still remain. Entries are kept per device tag so a device can
// be tuned independently: add an entry for every capabilitiesTag in
// `perfDevices` (jest.config.js). Initial values are provisional loose upper
// bounds, ~2x the ratios observed for the cjs build in a local Node/V8 harness
// run (eventStore ~223, combine ~500, arrayReplace ~146), so the first
// real-device runs do not fail on uncalibrated thresholds. Tighten them from
// stats/perf/<tag>.json as described in src/perf/README.md.
export const PERF_BUDGETS: Record<string, BudgetTable> = {
  ios: {
    eventStore: 500,
    combine: 1000,
    arrayReplace: 350,
  },
  android: {
    eventStore: 500,
    combine: 1000,
    arrayReplace: 350,
  },
}

export function resolveBudgets(deviceTag: string): BudgetTable {
  if (!Object.prototype.hasOwnProperty.call(PERF_BUDGETS, deviceTag)) {
    throw Error(
      `[perf] no performance budget configured for device tag "${deviceTag}". ` +
        `Known tags: ${Object.keys(PERF_BUDGETS).join(', ')}. ` +
        'Add an entry to PERF_BUDGETS in src/perf/perfConfig.ts',
    )
  }
  const budgets = PERF_BUDGETS[deviceTag]
  for (const metric of PERF_METRICS) {
    const budget = budgets[metric]
    if (typeof budget !== 'number' || !Number.isFinite(budget) || budget <= 0) {
      throw Error(
        `[perf] invalid budget for device tag "${deviceTag}" and metric "${metric}": ${String(
          budget,
        )}`,
      )
    }
  }
  return {...budgets}
}

export function resolveRatioMultiplier(raw?: string): number {
  if (raw === undefined || raw.trim() === '') return 1
  const multiplier = Number(raw)
  if (!Number.isFinite(multiplier) || multiplier <= 0) {
    throw Error(
      `[perf] PERF_RATIO_MULTIPLIER must be a positive number, got "${raw}"`,
    )
  }
  return multiplier
}

export function resolveEnforce(raw?: string): boolean {
  if (raw === undefined || raw.trim() === '') return true
  const value = raw.trim().toLowerCase()
  if (value === 'true' || value === '1') return true
  if (value === 'false' || value === '0') return false
  throw Error(`[perf] PERF_ENFORCE must be "true" or "false", got "${raw}"`)
}

function assertFinitePositive(value: number, where: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw Error(
      `${where} must be a finite positive number, got ${String(value)}`,
    )
  }
}

function assertValidRow(row: PerfRow): void {
  const where = `[perf] invalid performance row for metric "${String(
    row && row.name,
  )}"`
  if (!Number.isInteger(row.iterations) || row.iterations <= 0) {
    throw Error(
      `${where}: iterations must be a positive integer, got ${String(
        row.iterations,
      )}`,
    )
  }
  assertFinitePositive(row.controlMedianMs, `${where}: controlMedianMs`)
  if (
    typeof row.workloadMedianMs !== 'number' ||
    !Number.isFinite(row.workloadMedianMs) ||
    row.workloadMedianMs < 0
  ) {
    throw Error(
      `${where}: workloadMedianMs must be a finite non-negative number, got ${String(
        row.workloadMedianMs,
      )}`,
    )
  }
  assertFinitePositive(row.ratio, `${where}: ratio`)
  if (!Array.isArray(row.rounds) || row.rounds.length === 0) {
    throw Error(`${where}: rounds must be a non-empty array of measurements`)
  }
  row.rounds.forEach((round, index) => {
    const roundWhere = `${where}, round ${index}`
    assertFinitePositive(round.controlMs, `${roundWhere}: controlMs`)
    if (
      typeof round.workloadMs !== 'number' ||
      !Number.isFinite(round.workloadMs) ||
      round.workloadMs < 0
    ) {
      throw Error(
        `${roundWhere}: workloadMs must be a finite non-negative number, got ${String(
          round.workloadMs,
        )}`,
      )
    }
    assertFinitePositive(round.ratio, `${roundWhere}: ratio`)
  })
}

export function evaluateBudgets(
  rows: PerfRow[],
  budgets: BudgetTable,
  multiplier = 1,
): {rows: EvaluatedPerfRow[]; failures: EvaluatedPerfRow[]} {
  if (!Number.isFinite(multiplier) || multiplier <= 0) {
    throw Error(
      `[perf] ratio multiplier must be a positive number, got ${multiplier}`,
    )
  }
  const evaluated = rows.map(row => {
    assertValidRow(row)
    const budget = budgets[row.name]
    if (typeof budget !== 'number' || !Number.isFinite(budget)) {
      throw Error(`[perf] no budget for metric "${row.name}"`)
    }
    const effectiveBudget = round(budget * multiplier, 6)
    return {
      ...row,
      usPerOperation: round(
        (row.workloadMedianMs * 1000) / Math.max(row.iterations, 1),
        3,
      ),
      effectiveBudget,
      status: (row.ratio <= effectiveBudget ? 'pass' : 'fail') as
        'pass' | 'fail',
    }
  })
  return {
    rows: evaluated,
    failures: evaluated.filter(row => row.status === 'fail'),
  }
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}
