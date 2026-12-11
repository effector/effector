#!/usr/bin/env node
const {spawn} = require('child_process')
const fs = require('fs')
const http = require('http')
const os = require('os')
const path = require('path')

const here = __dirname
const repoRoot = path.resolve(here, '../..')
const screenshotsDir = path.join(repoRoot, 'verification', 'screenshots')
const artifactsDir = path.join(repoRoot, 'verification', 'artifacts')
const port = Number(process.env.VERIFY_PORT) || 8876
const url = `http://127.0.0.1:${port}/`

function resolvePlaywright() {
  const candidates = []
  if (process.env.PLAYWRIGHT_MODULE) {
    candidates.push(path.resolve(process.env.PLAYWRIGHT_MODULE))
  }
  candidates.push('playwright')
  const npxRoot = path.join(os.homedir(), '.npm', '_npx')
  try {
    for (const entry of fs.readdirSync(npxRoot)) {
      candidates.push(path.join(npxRoot, entry, 'node_modules', 'playwright'))
    }
  } catch (error) {
    // npx cache is optional
  }
  for (const candidate of candidates) {
    try {
      return require(candidate)
    } catch (error) {
      // try the next candidate
    }
  }
  throw new Error(
    'Playwright is not available. Install it with `npm i -D playwright && npx playwright install chromium`, or point PLAYWRIGHT_MODULE to a playwright package.',
  )
}

function requestStatus(target) {
  return new Promise(resolve => {
    const request = http.get(target, response => {
      response.resume()
      resolve(response.statusCode)
    })
    request.on('error', () => resolve(null))
    request.setTimeout(1000, () => {
      request.destroy()
      resolve(null)
    })
  })
}

async function waitForServer(target, timeoutMs) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if ((await requestStatus(target)) === 200) return
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  throw new Error(`server did not start on ${target} within ${timeoutMs}ms`)
}

async function waitForText(page, selector, text, timeout) {
  await page.waitForFunction(
    ({selector, text}) => {
      const element = document.querySelector(selector)
      return !!element && element.textContent.includes(text)
    },
    {selector, text},
    {timeout},
  )
}

const truncateLabel = (value, limit) =>
  value.length > limit ? `${value.slice(0, limit - 1)}…` : value

const sameSequence = (left, right) =>
  left.length === right.length &&
  left.every((value, index) => value === right[index])

async function main() {
  const {chromium} = resolvePlaywright()
  fs.mkdirSync(screenshotsDir, {recursive: true})
  fs.mkdirSync(artifactsDir, {recursive: true})

  const server = spawn(process.execPath, ['serve.cjs'], {
    cwd: here,
    env: {...process.env, PORT: String(port)},
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let serverOutput = ''
  server.stdout.on('data', chunk => {
    serverOutput += chunk
  })
  server.stderr.on('data', chunk => {
    serverOutput += chunk
  })

  const results = []
  const artifactPaths = []
  const check = (name, ok, details) => {
    results.push({name, ok: !!ok, details: details || ''})
    console.log(
      `${ok ? 'PASS' : 'FAIL'} ${name}${details ? `: ${details}` : ''}`,
    )
  }
  const failedCheck = (name, error) => {
    check(name, false, String((error && error.message) || error))
  }
  const writeArtifact = (name, content) => {
    const file = path.join(artifactsDir, name)
    fs.writeFileSync(file, content)
    artifactPaths.push(file)
    return file
  }

  let browser
  let browserVersion = ''
  try {
    await waitForServer(url, 10000)

    browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    })
    browserVersion = await browser.version()
    console.log(
      `BROWSER: Chromium ${browserVersion} (playwright), viewport 1440x1200, url ${url}`,
    )
    const page = await browser.newPage({viewport: {width: 1440, height: 1200}})
    const consoleErrors = []
    const pageErrors = []
    page.on('console', message => {
      if (message.type() === 'error') consoleErrors.push(message.text())
    })
    page.on('pageerror', error => pageErrors.push(String(error)))

    await page.goto(url, {waitUntil: 'load'})
    await page.waitForSelector('#graph svg g[data-kind]', {timeout: 10000})

    const title = await page.title()
    const heading = await page.textContent('.effector-graph h2')
    check(
      'B1 page loads',
      title.includes('Effector graph') && heading === 'Effector graph',
      `title="${title}", heading="${heading}"`,
    )

    const kindCounts = {}
    for (const kind of ['store', 'event', 'effect']) {
      kindCounts[kind] = await page.locator(`g[data-kind="${kind}"]`).count()
    }
    const totalCards = await page.locator('g[data-kind]').count()
    const kindFills = await page.$$eval('g[data-kind]', nodes =>
      nodes.map(node => {
        const rect = node.querySelector('rect')
        return {
          kind: node.getAttribute('data-kind') || '',
          fill: rect ? rect.getAttribute('fill') || '' : '',
        }
      }),
    )
    const expectedFills = {
      store: '#dff3e8',
      event: '#e3ecff',
      effect: '#ffe6c7',
    }
    const fillsMatch = kindFills.every(card => {
      const expected = expectedFills[card.kind]
      return expected ? card.fill === expected : true
    })
    check(
      'B2 node kinds render',
      totalCards > 0 &&
        kindCounts.store > 0 &&
        kindCounts.event > 0 &&
        kindCounts.effect > 0 &&
        fillsMatch,
      `total=${totalCards}, store=${kindCounts.store}, event=${kindCounts.event}, effect=${kindCounts.effect}, kind fills match=${fillsMatch}`,
    )

    const cardsOf = kind =>
      page.$$eval(
        `g[data-kind="${kind}"]`,
        nodes => nodes.map(node => node.textContent || ''),
      )
    const storeCards = (await cardsOf('store')).join('|')
    const eventCards = (await cardsOf('event')).join('|')
    const effectCards = (await cardsOf('effect')).join('|')
    check(
      'B3 cards show real units',
      storeCards.includes('$count') &&
        storeCards.includes('$doubled') &&
        eventCards.includes('increment') &&
        eventCards.includes('reset') &&
        effectCards.includes('saveCount'),
      'stores contain $count/$doubled, events contain increment/reset, effects contain saveCount',
    )

    const edgeKinds = await page.$$eval('path[marker-end]', nodes =>
      nodes.map(node => ({
        kind: node.getAttribute('data-kind') || '',
        dasharray: node.getAttribute('stroke-dasharray') || '',
      })),
    )
    const nextEdges = edgeKinds.filter(edge => edge.kind === 'next')
    const solidArrows = edgeKinds.filter(edge => !edge.dasharray).length
    const nextEdgesSolid =
      nextEdges.length > 0 && nextEdges.every(edge => !edge.dasharray)
    check(
      'B4 propagation arrows',
      solidArrows > 0 && nextEdgesSolid && solidArrows === nextEdges.length,
      `solid arrows=${solidArrows}, next edges=${nextEdges.length}, next edges solid=${nextEdgesSolid}`,
    )

    const legend = await page.textContent('.effector-graph-legend')
    check(
      'B5 legend explains kinds and edges',
      ['store', 'event', 'effect', 'solid', 'dashed', 'dotted'].every(word =>
        legend.toLowerCase().includes(word),
      ),
      `legend="${legend}"`,
    )

    const internalCards = await page.locator('g[data-kind="sample"]').count()
    check(
      'B6 unit view hides internal nodes',
      internalCards === 0,
      `sample cards in unit view=${internalCards}`,
    )

    let runtime = null
    try {
      runtime = await page.evaluate(() => {
        const demo = window.__effectorGraphDemo
        if (!demo) {
          throw new Error(
            'window.__effectorGraphDemo is missing; rebuild the example with `npm run build`',
          )
        }
        const snapshot = demo.capture.snapshot()
        const units = demo.unitGraph(snapshot)
        const cards = Array.from(
          document.querySelectorAll('.effector-graph svg g[data-kind]'),
        ).map(group => {
          const rect = group.querySelector('rect')
          const label = group.querySelector('text')
          return {
            id: group.getAttribute('data-id') || '',
            kind: group.getAttribute('data-kind') || '',
            label: label ? label.textContent || '' : '',
            fill: rect ? rect.getAttribute('fill') || '' : '',
          }
        })
        const edges = Array.from(
          document.querySelectorAll('.effector-graph svg path[marker-end]'),
        ).map(element => {
          const title = element.querySelector('title')
          return {
            title: title ? title.textContent || '' : '',
            dasharray: element.getAttribute('stroke-dasharray') || '',
            kind: element.getAttribute('data-kind') || '',
            source: element.getAttribute('data-source') || '',
            target: element.getAttribute('data-target') || '',
          }
        })
        const legend = document.querySelector('.effector-graph-legend')
        const status = document.querySelector('.effector-graph-status')
        const panel = document.querySelector('.effector-graph')
        const styles = Array.from(document.querySelectorAll('style'))
          .map(element => element.textContent || '')
          .join('\n')
        return {
          snapshot,
          units,
          cards,
          edges,
          legend: legend ? legend.textContent || '' : '',
          status: status ? status.textContent || '' : '',
          panelHtml: panel ? panel.outerHTML : '',
          styles,
        }
      })
      writeArtifact(
        'graph-runtime.json',
        `${JSON.stringify(
          {snapshot: runtime.snapshot, units: runtime.units},
          null,
          2,
        )}\n`,
      )
      writeArtifact(
        'dom-summary.json',
        `${JSON.stringify(
          {
            cards: runtime.cards,
            edges: runtime.edges,
            legend: runtime.legend,
            status: runtime.status,
          },
          null,
          2,
        )}\n`,
      )
      writeArtifact(
        'graph-units.html',
        `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Effector graph visualizer — rendered artifact</title>
<style>
${runtime.styles}
</style>
</head>
<body>
${runtime.panelHtml}
</body>
</html>
`,
      )
    } catch (error) {
      failedCheck('B7 rendered nodes match runtime snapshot', error)
      failedCheck('B8 rendered relationships match runtime unitGraph', error)
    }

    if (runtime) {
      const runtimeNodes = runtime.units.nodes
      const renderedKey = runtime.cards
        .map(card => `${card.id}|${card.kind}`)
        .sort()
      const expectedKey = runtimeNodes
        .map(node => `${node.id}|${node.kind}`)
        .sort()
      const nodeById = new Map(runtimeNodes.map(node => [node.id, node]))
      const labelsMatch = runtime.cards.every(card => {
        const node = nodeById.get(card.id)
        return node != null && truncateLabel(node.name, 24) === card.label
      })
      check(
        'B7 rendered nodes match runtime snapshot',
        sameSequence(renderedKey, expectedKey) && labelsMatch,
        `cards=${runtime.cards.length}, runtime unit nodes=${
          runtimeNodes.length
        }, ids match=${sameSequence(renderedKey, expectedKey)}, labels match=${labelsMatch}`,
      )

      const runtimeEdges = runtime.units.edges
      const expectedPairs = runtimeEdges
        .map(edge => `${edge.source}->${edge.target}`)
        .sort()
      const renderedNextEdges = runtime.edges.filter(
        edge => edge.kind === 'next',
      )
      const renderedPairs = renderedNextEdges
        .map(edge => `${edge.source}->${edge.target}`)
        .sort()
      const pairsMatch = sameSequence(renderedPairs, expectedPairs)
      const nameById = new Map(runtimeNodes.map(node => [node.id, node.name]))
      const expectedTitles = runtimeEdges
        .map(
          edge =>
            `next: ${nameById.get(edge.source)} → ${nameById.get(edge.target)}`,
        )
        .sort()
      const renderedTitles = renderedNextEdges.map(edge => edge.title).sort()
      const titlesMatch = sameSequence(renderedTitles, expectedTitles)
      check(
        'B8 rendered relationships match runtime unitGraph',
        pairsMatch && titlesMatch,
        `arrows=${renderedPairs.length}, runtime next edges=${expectedPairs.length}, id pairs match=${pairsMatch}, titles match=${titlesMatch}`,
      )
    }

    await page.screenshot({
      path: path.join(screenshotsDir, 'graph-visualizer-units.png'),
      fullPage: true,
    })

    try {
      await page.locator('button', {hasText: 'Increment'}).click()
      await waitForText(page, '#state', 'count: 1 · doubled: 2', 5000)
      const state = await page.textContent('#state')
      check(
        'B9 Increment drives the real store',
        state.includes('count: 1 · doubled: 2'),
        `#state="${state}"`,
      )
    } catch (error) {
      failedCheck('B9 Increment drives the real store', error)
    }

    try {
      await page.locator('button', {hasText: 'Reset'}).click()
      await waitForText(page, '#state', 'count: 0 · doubled: 0', 5000)
      const state = await page.textContent('#state')
      check(
        'B10 Reset drives the real store',
        state.includes('count: 0 · doubled: 0'),
        `#state="${state}"`,
      )
    } catch (error) {
      failedCheck('B10 Reset drives the real store', error)
    }

    try {
      await page.check('.effector-graph-controls input[type="checkbox"]')
      await page.waitForSelector('g[data-kind="sample"]', {timeout: 5000})
      const ownerDashes = await page.$$eval(
        'path[data-kind="owner"]',
        nodes => nodes.map(node => node.getAttribute('stroke-dasharray') || ''),
      )
      const linkDashes = await page.$$eval(
        'path[data-kind="link"]',
        nodes => nodes.map(node => node.getAttribute('stroke-dasharray') || ''),
      )
      const ownerPaths = ownerDashes.length
      const linkPaths = linkDashes.length
      const dashMapping =
        ownerDashes.every(value => value === '8 5') &&
        linkDashes.every(value => value === '2 4')
      check(
        'B11 internal view and ownership edges',
        ownerPaths > 0 && linkPaths > 0 && dashMapping,
        `sample cards visible, owner paths=${ownerPaths}, link paths=${linkPaths}, dash mapping match=${dashMapping}`,
      )
      const fullView = await page.evaluate(() => {
        const countsByKind = {}
        document
          .querySelectorAll('.effector-graph svg g[data-kind]')
          .forEach(group => {
            const kind = group.getAttribute('data-kind') || ''
            countsByKind[kind] = (countsByKind[kind] || 0) + 1
          })
        const ownerTitles = Array.from(
          document.querySelectorAll(
            '.effector-graph svg path[data-kind="owner"] title',
          ),
        ).map(title => title.textContent || '')
        const linkTitles = Array.from(
          document.querySelectorAll(
            '.effector-graph svg path[data-kind="link"] title',
          ),
        ).map(title => title.textContent || '')
        const status = document.querySelector('.effector-graph-status')
        return {
          countsByKind,
          edgesByKind: {owner: ownerTitles.length, link: linkTitles.length},
          sampleOwnerTitles: ownerTitles.slice(0, 5),
          sampleLinkTitles: linkTitles.slice(0, 5),
          status: status ? status.textContent || '' : '',
        }
      })
      writeArtifact(
        'dom-summary-full.json',
        `${JSON.stringify(fullView, null, 2)}\n`,
      )
    } catch (error) {
      failedCheck('B11 internal view and ownership edges', error)
    }

    await page.screenshot({
      path: path.join(screenshotsDir, 'graph-visualizer-full.png'),
      fullPage: true,
    })

    try {
      await page.locator('button', {hasText: 'Add 300 stores'}).click()
      await page.waitForFunction(
        () => {
          const status = document.querySelector('.effector-graph-status')
          return !!status && status.textContent.includes('limited to 250')
        },
        undefined,
        {timeout: 5000},
      )
      const status = await page.textContent('.effector-graph-status')
      const rendered = await page.locator('g[data-kind]').count()
      check(
        'B12 render cap and status',
        status.includes('limited to 250') && rendered === 250,
        `cards=${rendered}, status="${status}"`,
      )
    } catch (error) {
      failedCheck('B12 render cap and status', error)
    }

    try {
      await page
        .locator('.effector-graph-controls input[type="search"]')
        .fill('$extra-299')
      await page.waitForFunction(
        () => {
          const svg = document.querySelector('.effector-graph svg')
          const status = document.querySelector('.effector-graph-status')
          return (
            !!svg &&
            svg.textContent.includes('$extra-299') &&
            !!status &&
            !status.textContent.includes('limited to 250')
          )
        },
        undefined,
        {timeout: 5000},
      )
      const svgText = await page.textContent('.effector-graph svg')
      check(
        'B13 search across the render cap',
        svgText.includes('$extra-299'),
        'svg contains "$extra-299" and the cap notice is gone',
      )
    } catch (error) {
      failedCheck('B13 search across the render cap', error)
    }

    try {
      await page.locator('button', {hasText: 'Dispose visualizer'}).click()
      await page.waitForFunction(
        () => !document.querySelector('#graph .effector-graph'),
        undefined,
        {timeout: 5000},
      )
      const effectStatus = await page.textContent('#effect-status')
      const graphChildren = await page.locator('#graph > *').count()
      check(
        'B14 dispose tears down the view',
        graphChildren === 0 && effectStatus.includes('disposed'),
        `#graph children=${graphChildren}, status="${effectStatus}"`,
      )
    } catch (error) {
      failedCheck('B14 dispose tears down the view', error)
    }

    check(
      'B15 no browser errors',
      consoleErrors.length === 0 && pageErrors.length === 0,
      `console errors=${consoleErrors.length}${
        consoleErrors.length ? ` [${consoleErrors.join('; ')}]` : ''
      }, page errors=${pageErrors.length}${
        pageErrors.length ? ` [${pageErrors.join('; ')}]` : ''
      }`,
    )
  } finally {
    if (browser) await browser.close()
    server.kill()
  }

  const passed = results.filter(result => result.ok).length
  const failed = results.length - passed
  const screenshots = fs
    .readdirSync(screenshotsDir)
    .filter(name => name.endsWith('.png'))
    .map(name => path.join(screenshotsDir, name))

  console.log(`BROWSER CHECKS: ${passed} passed, ${failed} failed`)
  console.log(`screenshots: ${screenshots.join(', ')}`)

  const summaryFile = path.join(artifactsDir, 'browser-checks.json')
  fs.writeFileSync(
    summaryFile,
    `${JSON.stringify(
      {
        url,
        browser: {name: 'chromium', version: browserVersion},
        viewport: {width: 1440, height: 1200},
        checks: results,
        passed,
        failed,
        artifacts: [...artifactPaths, summaryFile],
      },
      null,
      2,
    )}\n`,
  )
  console.log(`artifacts: ${[...artifactPaths, summaryFile].join(', ')}`)

  if (failed) {
    console.error(serverOutput)
    process.exitCode = 1
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
