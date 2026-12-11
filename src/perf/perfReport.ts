import {mkdirSync, writeFileSync} from 'fs'
import {join} from 'path'

import type {EvaluatedPerfRow} from './perfConfig'

export type PublicDeviceInfo = {
  device: string
  browser: string
  platform: string
}

export type PerfRecord = {
  type: 'effector-perf-result'
  status: 'pass' | 'fail'
  enforced: boolean
  deviceTag: string
  device: string
  browser: string
  platform: string
  build: string
  ratioMultiplier: number
  generatedAt: string
  rows: EvaluatedPerfRow[]
  failures: EvaluatedPerfRow[]
}

// only these capability fields may reach the report: BrowserStack sessions may
// echo credentials back in capabilities, and reports are printed and archived
type DeviceField =
  | 'deviceName'
  | 'browserName'
  | 'browserVersion'
  | 'platformName'
  | 'platformVersion'
  | 'os'
  | 'osVersion'

type UnknownRecord = Record<string, unknown>

function readCapability(
  capabilities: UnknownRecord,
  field: DeviceField,
): string | undefined {
  const direct = capabilities[field]
  if (typeof direct === 'string' && direct.length > 0) return direct
  const options = capabilities['bstack:options']
  if (options && typeof options === 'object') {
    const nested = (options as UnknownRecord)[field]
    if (typeof nested === 'string' && nested.length > 0) return nested
  }
  return undefined
}

export function publicDeviceInfo(capabilities: unknown): PublicDeviceInfo {
  const caps: UnknownRecord =
    capabilities && typeof capabilities === 'object'
      ? (capabilities as UnknownRecord)
      : {}
  const deviceName = readCapability(caps, 'deviceName')
  const platformName =
    readCapability(caps, 'platformName') || readCapability(caps, 'os')
  const platformVersion =
    readCapability(caps, 'platformVersion') || readCapability(caps, 'osVersion')
  const browserName = readCapability(caps, 'browserName')
  const browserVersion = readCapability(caps, 'browserVersion')

  return {
    device: deviceName || platformName || 'unknown',
    browser:
      [browserName, browserVersion].filter(Boolean).join(' ') || 'unknown',
    platform:
      [platformName, platformVersion].filter(Boolean).join(' ') || 'unknown',
  }
}

export function buildPerfRecord({
  deviceTag,
  deviceInfo,
  build,
  ratioMultiplier,
  rows,
  failures,
  enforced = true,
  generatedAt = new Date().toISOString(),
}: {
  deviceTag: string
  deviceInfo: PublicDeviceInfo
  build: string
  ratioMultiplier: number
  rows: EvaluatedPerfRow[]
  failures: EvaluatedPerfRow[]
  enforced?: boolean
  generatedAt?: string
}): PerfRecord {
  return {
    type: 'effector-perf-result',
    status: failures.length > 0 ? 'fail' : 'pass',
    enforced,
    deviceTag,
    device: deviceInfo.device,
    browser: deviceInfo.browser,
    platform: deviceInfo.platform,
    build,
    ratioMultiplier,
    generatedAt,
    rows,
    failures,
  }
}

export function writePerfRecord(
  repoRoot: string,
  deviceTag: string,
  record: PerfRecord,
): string | null {
  try {
    const dir = join(repoRoot, 'stats', 'perf')
    mkdirSync(dir, {recursive: true})
    const file = join(dir, `${sanitizeFileName(deviceTag)}.json`)
    writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`)
    return file
  } catch (error) {
    console.warn(
      '[perf] cannot write perf report:',
      error instanceof Error ? error.message : String(error),
    )
    return null
  }
}

function sanitizeFileName(tag: string): string {
  const safe = tag.replace(/[^a-zA-Z0-9_-]+/g, '-')
  return safe || 'unknown'
}
