import {resolve} from 'path'
import type {BrowserObject} from 'webdriverio'

import {benchmarkDefaults, buildBenchmarkSource} from './benchmarkSource'
import {
  evaluateBudgets,
  resolveBudgets,
  resolveEnforce,
  resolveRatioMultiplier,
  type PerfReport,
} from './perfConfig'
import {buildPerfRecord, publicDeviceInfo, writePerfRecord} from './perfReport'

declare const capabilitiesTag: string
declare const effectorBuild: string
declare const initBrowser: () => Promise<void>
declare const browser: BrowserObject
declare const execFunc: <T>(cb: (() => Promise<T> | T) | string) => Promise<T>

beforeEach(async () => {
  await initBrowser()
}, 30e3)

test('performance budgets on real devices', async () => {
  const report = await execFunc<PerfReport>(buildBenchmarkSource())

  expect(report.rows.map(row => row.name)).toEqual([
    'eventStore',
    'combine',
    'arrayReplace',
  ])

  const {integrity} = report
  expect(integrity.eventState).toBe(integrity.eventSeq)
  expect(integrity.eventSeen).toBe(integrity.eventSeq + 1)
  expect(integrity.combineState).toBe(integrity.combineSeq)
  expect(integrity.combineSeen).toBe(integrity.combineSeq + 1)
  expect(integrity.arrayState).toBe(integrity.arraySeq)
  expect(integrity.arraySeen).toBe(integrity.arraySeq + 1)

  const controlChecks = [
    [
      report.rows[0],
      integrity.eventControlCount,
      integrity.eventControlChecksum,
    ],
    [
      report.rows[1],
      integrity.combineControlCount,
      integrity.combineControlChecksum,
    ],
    [
      report.rows[2],
      integrity.arrayControlCount,
      integrity.arrayControlChecksum,
    ],
  ] as const
  for (const [row, count, checksum] of controlChecks) {
    expect(count).toBeGreaterThanOrEqual(
      row.iterations * benchmarkDefaults.rounds,
    )
    expect(Number.isFinite(checksum)).toBe(true)
  }

  const budgets = resolveBudgets(capabilitiesTag)
  const ratioMultiplier = resolveRatioMultiplier(
    process.env.PERF_RATIO_MULTIPLIER,
  )
  const enforced = resolveEnforce(process.env.PERF_ENFORCE)
  const evaluated = evaluateBudgets(report.rows, budgets, ratioMultiplier)
  const record = buildPerfRecord({
    deviceTag: capabilitiesTag,
    deviceInfo: publicDeviceInfo(browser.capabilities),
    build: effectorBuild,
    ratioMultiplier,
    enforced,
    rows: evaluated.rows,
    failures: evaluated.failures,
  })
  const reportPath = writePerfRecord(
    resolve(__dirname, '..', '..'),
    capabilitiesTag,
    record,
  )

  console.log(`[perf] ${JSON.stringify(record)}`)
  if (reportPath) console.log(`[perf] report written to ${reportPath}`)

  if (enforced) {
    expect(evaluated.failures).toEqual([])
  } else {
    console.warn(
      `[perf] PERF_ENFORCE=false: ${evaluated.failures.length} budget failure(s) recorded but not enforced`,
    )
  }
})
