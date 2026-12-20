import fs from 'fs'
import path from 'path'
import {transformFileSync, transformSync} from '@babel/core'
import {formatCode} from './utils'

import babelPlugin from '../babel-plugin'

describe('babel-plugin', () => {
  it('leaves unrelated member calls untouched without Effector imports', () => {
    const source = `
      const handler = Animated.event([], {
        useNativeDriver: true,
      })
    `
    const {code} = transformSync(source, {
      configFile: false,
      babelrc: false,
      plugins: [babelPlugin],
    })

    expect(formatCode(code)).toBe(formatCode(source))
  })

  it('transforms legacy methods only on recognized domain receivers', () => {
    const source = `
      import {createDomain as makeDomain} from 'effector'
      import {createDomain as makeOther} from 'other'
      const domain = makeDomain()
      const nested = domain.createDomain()
      const alias = nested
      const event = alias.event()
      const unrelated = makeOther()
      unrelated.event()
      function shadow(domain) {
        domain.event()
      }
    `
    const {code} = transformSync(source, {
      configFile: false,
      babelrc: false,
      plugins: [babelPlugin],
    })

    const formatted = formatCode(code)
    expect(formatted).toMatch(/alias\.event\(\{\s+name: 'event',\s+sid:/)
    expect(formatted).toContain('unrelated.event()')
    expect(formatted).toContain('domain.event()')
  })

  const fixturesDir = path.join(__dirname, 'fixtures')
  const testCases = fs
    .readdirSync(fixturesDir)
    .filter(file => file.endsWith('.js'))
    .sort()
  for (const caseFile of testCases) {
    const isMultiPass = caseFile.includes('multiPass')
    const caseName = caseFile.split('-').join(' ').slice(0, -3)

    const optionsName = `${caseFile.slice(0, -3)}.options.json`
    const optionsPath = path.join(fixturesDir, optionsName)
    const hasOptions = fs.existsSync(optionsPath)

    if (isMultiPass) {
      it('support multiple passes of babel plugin', () => {
        const options = {filename: true, addLoc: true}
        const fixturePath = path.join(fixturesDir, caseFile)
        const fixture = transformFileSync(fixturePath, {
          configFile: false,
          babelrc: false,
          envName: 'test',
          plugins: [
            [babelPlugin, options],
            [babelPlugin, options, 'effector-logger'],
          ],
        })?.code

        expect(formatCode(fixture)).toMatchSnapshot()
      })
    } else if (hasOptions) {
      const options = JSON.parse(
        fs.readFileSync(optionsPath, {encoding: 'utf8'}).toString(),
      )

      it(`should ${caseName} with options`, () => {
        const fixturePath = path.join(fixturesDir, caseFile)
        const fixture = transformFileSync(fixturePath, {
          configFile: false,
          babelrc: false,
          envName: 'test',
          plugins: [[babelPlugin, options]],
        })?.code

        expect(formatCode(fixture)).toMatchSnapshot()
      })
    } else {
      it(`should ${caseName}`, () => {
        const fixturePath = path.join(fixturesDir, caseFile)
        const fixture = transformFileSync(fixturePath, {
          configFile: path.join(__dirname, '.babelrc'),
        })?.code

        expect(formatCode(fixture)).toMatchSnapshot()
      })
    }
  }
})
