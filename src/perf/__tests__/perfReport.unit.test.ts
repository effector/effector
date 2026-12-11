import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'fs'
import {tmpdir} from 'os'
import {join} from 'path'

import {evaluateBudgets, type PerfRow} from '../perfConfig'
import {
  buildPerfRecord,
  publicDeviceInfo,
  writePerfRecord,
  type PerfRecord,
} from '../perfReport'

function makeRows(): PerfRow[] {
  return [
    {
      name: 'eventStore',
      iterations: 1000,
      controlMedianMs: 4,
      workloadMedianMs: 40,
      ratio: 10,
      rounds: [
        {controlMs: 4, workloadMs: 40, ratio: 10},
        {controlMs: 4.1, workloadMs: 41, ratio: 10},
      ],
    },
    {
      name: 'combine',
      iterations: 1000,
      controlMedianMs: 4,
      workloadMedianMs: 60,
      ratio: 15,
      rounds: [{controlMs: 4, workloadMs: 60, ratio: 15}],
    },
    {
      name: 'arrayReplace',
      iterations: 1000,
      controlMedianMs: 4,
      workloadMedianMs: 20,
      ratio: 5,
      rounds: [{controlMs: 4, workloadMs: 20, ratio: 5}],
    },
  ]
}

function makeRecord(overrides: Partial<PerfRecord> = {}): PerfRecord {
  const evaluated = evaluateBudgets(makeRows(), {
    eventStore: 100,
    combine: 100,
    arrayReplace: 100,
  })
  return {
    ...buildPerfRecord({
      deviceTag: 'ios',
      deviceInfo: {
        device: 'iPhone 14',
        browser: 'Safari 16.0',
        platform: 'iOS 16',
      },
      build: 'cjs',
      ratioMultiplier: 1,
      rows: evaluated.rows,
      failures: evaluated.failures,
      generatedAt: '2026-12-11T00:00:00.000Z',
    }),
    ...overrides,
  }
}

describe('publicDeviceInfo', () => {
  test('reads root-level capabilities', () => {
    expect(
      publicDeviceInfo({
        deviceName: 'iPhone 14',
        browserName: 'safari',
        browserVersion: '16.0',
        platformName: 'iOS',
        platformVersion: '16',
      }),
    ).toEqual({
      device: 'iPhone 14',
      browser: 'safari 16.0',
      platform: 'iOS 16',
    })
  })

  test('reads capabilities nested in bstack:options', () => {
    expect(
      publicDeviceInfo({
        'bstack:options': {
          deviceName: 'Samsung Galaxy S23',
          os: 'android',
          osVersion: '13.0',
          browserName: 'chrome',
          browserVersion: '112.0',
        },
      }),
    ).toEqual({
      device: 'Samsung Galaxy S23',
      browser: 'chrome 112.0',
      platform: 'android 13.0',
    })
  })

  test('falls back to unknown for missing fields', () => {
    expect(publicDeviceInfo(undefined)).toEqual({
      device: 'unknown',
      browser: 'unknown',
      platform: 'unknown',
    })
  })

  test('never copies credentials into the public shape', () => {
    const info = publicDeviceInfo({
      userName: 'user-123',
      accessKey: 'secret-key-123',
      localIdentifier: 'local-abc',
      deviceName: 'iPhone 14',
      'bstack:options': {
        userName: 'user-123',
        accessKey: 'secret-key-123',
        local: 'true',
        localIdentifier: 'local-abc',
        deviceName: 'iPhone 14',
        browserName: 'safari',
      },
    })
    expect(Object.keys(info).sort()).toEqual(['browser', 'device', 'platform'])
    const serialized = JSON.stringify(info)
    expect(serialized).not.toContain('user-123')
    expect(serialized).not.toContain('secret-key-123')
    expect(serialized).not.toContain('local-abc')
  })
})

describe('buildPerfRecord', () => {
  test('reports pass with device, metric, budget and status fields', () => {
    const record = makeRecord()
    expect(record.type).toBe('effector-perf-result')
    expect(record.status).toBe('pass')
    expect(record.enforced).toBe(true)
    expect(record.deviceTag).toBe('ios')
    expect(record.device).toBe('iPhone 14')
    expect(record.browser).toBe('Safari 16.0')
    expect(record.platform).toBe('iOS 16')
    expect(record.build).toBe('cjs')
    expect(record.ratioMultiplier).toBe(1)
    expect(record.generatedAt).toBe('2026-12-11T00:00:00.000Z')
    expect(record.failures).toEqual([])
    expect(record.rows.map(row => row.rounds.length)).toEqual([2, 1, 1])
    for (const row of record.rows) {
      expect(row).toEqual(
        expect.objectContaining({
          name: expect.any(String),
          ratio: expect.any(Number),
          effectiveBudget: expect.any(Number),
          usPerOperation: expect.any(Number),
          status: 'pass',
        }),
      )
    }
  })

  test('records whether the budget gate was enforced', () => {
    const evaluated = evaluateBudgets(makeRows(), {
      eventStore: 1,
      combine: 100,
      arrayReplace: 100,
    })
    const record = buildPerfRecord({
      deviceTag: 'ios',
      deviceInfo: {
        device: 'iPhone 14',
        browser: 'Safari 16.0',
        platform: 'iOS 16',
      },
      build: 'cjs',
      ratioMultiplier: 1,
      enforced: false,
      rows: evaluated.rows,
      failures: evaluated.failures,
    })
    expect(record.status).toBe('fail')
    expect(record.enforced).toBe(false)
    expect(record.failures.map(row => row.name)).toEqual(['eventStore'])
    expect(record.failures[0].rounds).toHaveLength(2)
  })

  test('reports fail when any row exceeds its budget', () => {
    const evaluated = evaluateBudgets(
      makeRows(),
      {
        eventStore: 1,
        combine: 100,
        arrayReplace: 100,
      },
      0.5,
    )
    const record = buildPerfRecord({
      deviceTag: 'android',
      deviceInfo: {
        device: 'Samsung Galaxy S23',
        browser: 'chrome 112.0',
        platform: 'android 13.0',
      },
      build: 'cjs',
      ratioMultiplier: 0.5,
      rows: evaluated.rows,
      failures: evaluated.failures,
    })
    expect(record.status).toBe('fail')
    expect(record.failures.map(row => row.name)).toEqual(['eventStore'])
    expect(record.failures[0].effectiveBudget).toBe(0.5)
  })
})

describe('writePerfRecord', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'effector-perf-'))
  })

  afterEach(() => {
    rmSync(dir, {recursive: true, force: true})
  })

  test('writes a json report under stats/perf', () => {
    const record = makeRecord()
    const file = writePerfRecord(dir, 'ios', record)
    expect(file).toBe(join(dir, 'stats', 'perf', 'ios.json'))
    expect(JSON.parse(readFileSync(file as string, 'utf8'))).toEqual(record)
  })

  test('sanitizes device tags into safe file names', () => {
    const file = writePerfRecord(dir, 'my tag/1', makeRecord())
    expect(file).toBe(join(dir, 'stats', 'perf', 'my-tag-1.json'))
  })

  test('warns and returns null when the report cannot be written', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const blocked = join(dir, 'blocked')
    writeFileSync(blocked, '')
    try {
      expect(writePerfRecord(blocked, 'ios', makeRecord())).toBeNull()
      expect(warn).toHaveBeenCalledWith(
        '[perf] cannot write perf report:',
        expect.any(String),
      )
    } finally {
      warn.mockRestore()
    }
  })
})
