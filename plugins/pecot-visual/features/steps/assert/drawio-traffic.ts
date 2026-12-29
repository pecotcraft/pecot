/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリと、リポの fixture */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { drawioExportDefaultDependencies } from '../../../cli/src/commands/drawio/export.js'
import { exportPdf } from '../../../cli/src/infra/drawio/pdf.js'
import { capturePng, exportViaEmbed } from '../../../cli/src/infra/drawio/screenshot.js'
import { launchChromium } from '../../../cli/src/infra/playwright/launch.js'
import { chromiumDefaultDependencies } from '../../../cli/src/mcp/tools/_shared.js'
import { drawioCreateTool, drawioCreateToolDefaultDependencies, handleDrawioCreate } from '../../../cli/src/mcp/tools/drawio-create.js'
import { drawioExportTool, handleDrawioExport } from '../../../cli/src/mcp/tools/drawio-export.js'
import { CLI_ROOT } from '../../../cli/tests/_helpers/mcp-stdio.js'
import { saveDiagram } from './drawio-html-png.js'
import { connectInProcess, inWork, localizeInput } from './in-process-server.js'
import { useCaller } from './tool-call.js'
import { CALL_TIMEOUT_MS } from './visual.js'

const IMAGE_FILE = path.join(CLI_ROOT, 'tests', 'fixtures', 'themes', 'with-declaration', 'public', 'sample.png')
const DIAGRAMS_NET = /(?:^|\.)diagrams\.net$/

type Browser = Awaited<ReturnType<NonNullable<Parameters<typeof capturePng>[3]>>>
type Page = Awaited<ReturnType<Browser['newPage']>>
type Request = Awaited<ReturnType<Page['waitForRequest']>>

interface Traffic {
  // diagrams.net に送信された要求の、URL・ヘッダー・本文
  readonly sent: string[]
  // 社内のサーバーのテストダブルが応答する画像の URL
  imageUrl: string | undefined
}

const traffics = new WeakMap<AssertWorld, Traffic>()

function trafficOf(world: AssertWorld): Traffic {
  const existing = traffics.get(world)
  if (existing !== undefined) return existing
  const created: Traffic = { sent: [], imageUrl: undefined }
  traffics.set(world, created)
  return created
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text)
  }
  catch {
    return text
  }
}

function describeRequest(request: Request): string {
  const body = request.postDataBuffer()?.toString('latin1') ?? ''
  return [request.method(), request.url(), JSON.stringify(request.headers()), body].map(part => decoded(part)).join('\n')
}

function isDiagramsNet(url: string): boolean {
  return DIAGRAMS_NET.test(new URL(url).hostname)
}

// 実物の Chromium が送信する要求を記録する。ツールが自分で応答した要求は、外部に送信されないので記録しない
async function launchRecorded(traffic: Traffic): Promise<Browser> {
  const browser = await launchChromium()
  const newPage = browser.newPage.bind(browser)
  browser.newPage = async (...pageArguments) => {
    const page = await newPage(...pageArguments)
    // tsx が関数に挿入する補助の関数 __name を、ページでも定義する
    await page.addInitScript('globalThis.__name = (value) => value')
    await page.evaluate('globalThis.__name = (value) => value')
    const context = page.context()
    await context.route(isRecorded, async (route) => {
      traffic.sent.push(describeRequest(route.request()))
      await route.continue()
    })
    // リダイレクトの先と Service Worker の要求は、route に渡らない
    context.on('request', (request) => {
      if (isDiagramsNet(request.url()) && (request.redirectedFrom() !== null || request.serviceWorker() !== null)) traffic.sent.push(describeRequest(request))
    })
    page.on('websocket', (socket) => {
      if (!isDiagramsNet(socket.url())) return
      traffic.sent.push(decoded(socket.url()))
      socket.on('framesent', ({ payload }) => {
        traffic.sent.push(String(payload))
      })
    })
    const { imageUrl } = traffic
    if (imageUrl !== undefined) await context.route(imageUrl, route => route.fulfill({ status: 200, contentType: 'image/png', path: IMAGE_FILE }))
    return page
  }
  return browser
}

function isRecorded(url: URL): boolean {
  return isDiagramsNet(url.href)
}

function useRecordedBrowser(world: AssertWorld): void {
  const traffic = trafficOf(world)
  const launch = (): Promise<Browser> => launchRecorded(traffic)
  const create = drawioCreateToolDefaultDependencies()
  const tools = [
    {
      ...drawioCreateTool,
      handler: (...[input, call, context]: Parameters<typeof drawioCreateTool.handler>) => handleDrawioCreate(input, call, context, {
        ...create,
        url: { ...create.url, capturePng: (xml, outputPath, fonts) => capturePng(xml, outputPath, fonts, launch) },
      }),
    },
    {
      ...drawioExportTool,
      handler: (...[input, call, context]: Parameters<typeof drawioExportTool.handler>) => handleDrawioExport(input, call, context, {
        chromium: chromiumDefaultDependencies(),
        export: {
          ...drawioExportDefaultDependencies(),
          exportSvg: async (xml) => {
            const svg = await exportViaEmbed(xml, { format: 'svg' }, launch)
            return svg.toString('utf8')
          },
          exportPdf: (svg, outputPath) => exportPdf(svg, outputPath, launch),
        },
      }),
    },
  ]
  useCaller(world, async (name, input) => {
    const client = await connectInProcess(world, tools)
    return await client.callTool({ name, arguments: localizeInput(world, input) }, { timeout: CALL_TIMEOUT_MS })
  })
}

Given(/^`\/work\/flow\.drawio` に、ラベル・ページの名前・ツールチップに `([^`]+)` を含む図が保存されている$/, function (this: AssertWorld, text: string) {
  saveDiagram(this, [
    `<UserObject id="box" label="${text} の受付" tooltip="${text} の説明"><mxCell style="rounded=1;whiteSpace=wrap;html=1;fontFamily=sans-serif;" vertex="1" parent="1"><mxGeometry x="40" y="40" width="240" height="80" as="geometry"/></mxCell></UserObject>`,
  ], `${text} の流れ`)
  useRecordedBrowser(this)
})

Given(/^社内のサーバーに、画像 `([^`]+)` がある$/, function (this: AssertWorld, url: string) {
  trafficOf(this).imageUrl = url
})

Given(/^`\/work\/flow\.drawio` に、この画像の URL を指定した図が保存されている$/, function (this: AssertWorld) {
  const { imageUrl } = trafficOf(this)
  if (imageUrl === undefined) throw new Error('先に Given で画像の URL を決めてください')
  saveDiagram(this, [`<mxCell id="logo" value="" style="shape=image;html=1;image=${imageUrl};" vertex="1" parent="1"><mxGeometry x="40" y="40" width="64" height="64" as="geometry"/></mxCell>`])
  useRecordedBrowser(this)
})

Then(/^`(\/work\/[^`]+\.svg)` に、画像のデータが埋め込まれている$/, function (this: AssertWorld, file: string) {
  const svg = readFileSync(inWork(this, file), 'utf8')
  this.attach(svg, { mediaType: 'image/svg+xml', fileName: path.basename(file) })
  const references = svg.matchAll(/<image\s[^>]*href="([^"]*)"/g).map(match => match[1] ?? '').toArray()
  assert.deepEqual(references.map(reference => reference.startsWith('data:image/png;base64,') ? '画像のデータ' : reference), ['画像のデータ'])
})

Then(/^diagrams\.net への要求の URL・ヘッダー・本文に、`([^`]+)` が無い$/, function (this: AssertWorld, text: string) {
  const { sent } = trafficOf(this)
  this.attach(sent.join('\n\n'), { mediaType: 'text/plain', fileName: 'diagrams.net への要求' })
  // 1 件も記録していなければ、記録の失敗として扱う
  assert.deepEqual({ recorded: sent.length > 0, leaked: sent.filter(request => request.includes(text)) }, { recorded: true, leaked: [] })
})
/* eslint-enable security/detect-non-literal-fs-filename */
