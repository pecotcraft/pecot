/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { decodeData } from '../../../cli/src/domain/drawio/url.js'
import { launchChromium } from '../../../cli/src/infra/playwright/launch.js'
import { drawioCreateTool, drawioCreateToolDefaultDependencies, handleDrawioCreate } from '../../../cli/src/mcp/tools/drawio-create.js'
import { drawioExportTool } from '../../../cli/src/mcp/tools/drawio-export.js'
import { connectInProcess, inWork, localizeInput, placeDiagram, useInProcess } from './in-process-server.js'
import { isRecord, resultOf, structuredOf, useCaller } from './tool-call.js'
import type { ToolCallResult } from './tool-call.js'
import { CALL_TIMEOUT_MS, createProjectDirectory, withServer } from './visual.js'

const THEME_PACKAGE = 'slidev-theme-pecotv-test-declared'
const DIAGRAM = '/work/flow.drawio'
const HTML = '/work/flow.drawio.html'
const PNG = '/work/flow.drawio.png'
const VIEWER_ORIGIN = 'https://app.diagrams.net/'
const PNG_SIGNATURE = '89504e470d0a1a0a'
// 単色の空の画像は、圧縮すると 1 KB に満たない
const DRAWN_PNG_MIN_BYTES = 2000
// 共有の図 minimal.drawio に含まれるコメント
const DIAGRAM_COMMENT = '<!-- comment to be stripped -->'
const RENDER_FAILURE = '描画の失敗のテストダブル'
const RULE_ID = 'no-ai-hype-expressions'
// 違反する文を完成形でソースに残さないように、語を分けて組み立てる
const VIOLATING_LABELS = ['基盤', '仕組み', '設計'].map(noun => ['ゲーム', 'チェンジャー', `となる${noun}です。`].join(''))
const CLEAN_LABEL = '処理の流れを説明します。'

function cell(id: string, value: string, y: number): string {
  return `<mxCell id="${id}" value="${value}" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#ffffff;strokeColor=#4f46e5;fontFamily=sans-serif;" vertex="1" parent="1">`
    + `<mxGeometry x="40" y="${String(y)}" width="240" height="80" as="geometry"/></mxCell>`
}

function iconCell(id: string, reference: string): string {
  return `<mxCell id="${id}" value="" style="shape=image;image=${reference};" vertex="1" parent="1"><mxGeometry x="40" y="40" width="64" height="64" as="geometry"/></mxCell>`
}

export function saveDiagram(world: AssertWorld, cells: readonly string[], pageName = 'scenario'): void {
  mkdirSync(world.childCwd, { recursive: true })
  writeFileSync(
    inWork(world, DIAGRAM),
    `<mxfile><diagram name="${pageName}"><mxGraphModel page="0" grid="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join('')}</root></mxGraphModel></diagram></mxfile>`,
  )
}

// 実物の Chromium につなぐときは、build した MCP サーバを子プロセスで起動する
async function callBuiltServer(world: AssertWorld, name: string, input: Readonly<Record<string, unknown>>): Promise<ToolCallResult> {
  return await withServer(world, async client => await client.callTool({ name, arguments: localizeInput(world, input) }, { timeout: CALL_TIMEOUT_MS }))
}

export function useBuiltServer(world: AssertWorld): void {
  useCaller(world, (name, input) => callBuiltServer(world, name, input))
}

function savedDiagram(world: AssertWorld): string {
  return readFileSync(inWork(world, DIAGRAM), 'utf8')
}

function diagramInUrl(url: string): string {
  const { origin, hash } = new URL(url)
  assert.deepEqual({ origin: `${origin}/`, data: hash.slice(0, 2) }, { origin: VIEWER_ORIGIN, data: '#R' })
  return decodeData(decodeURIComponent(hash.slice(2)))
}

function presence(world: AssertWorld, ...files: readonly string[]): Readonly<Record<string, boolean>> {
  return Object.fromEntries(files.map(file => [file, existsSync(inWork(world, file))]))
}

interface ToolConditions {
  readonly installed: boolean
}

// Chromium の有無と PNG の描画だけをテストダブルに替えて、drawio_create を登録する
async function serveWithDoubles(world: AssertWorld, { installed }: ToolConditions): Promise<void> {
  const defaults = drawioCreateToolDefaultDependencies()
  await connectInProcess(world, [{
    ...drawioCreateTool,
    handler: (input, call, context) => handleDrawioCreate(input, call, context, {
      chromium: {
        launch: () => installed
          ? Promise.resolve({ close: () => Promise.resolve() })
          : Promise.reject(new Error('Executable doesn\'t exist at /doubled/ms-playwright')),
        browsersRoot: () => '/doubled/ms-playwright',
        install: () => Promise.reject(new Error('Chromium をダウンロードしようとしました')),
        host: defaults.chromium.host,
      },
      url: { ...defaults.url, capturePng: () => Promise.reject(new Error(RENDER_FAILURE)) },
    }),
  }])
}

Given(/^`\/work\/flow\.drawio` に、日本語のラベルを含む図が保存されている$/, function (this: AssertWorld) {
  saveDiagram(this, [cell('title', '実描画の確認', 40), cell('box', '日本語テキストを含む図形', 160)])
  useBuiltServer(this)
})

Given(/^`\/work\/flow\.drawio` に、フォントと折り返しの警告の対象にならない図が保存されている$/, function (this: AssertWorld) {
  saveDiagram(this, [cell('box', '受付', 40)])
  useInProcess(this)
})

Given(/^`\/work\/flow\.drawio` に、pecot-visual に同梱のアイコンを `icon:\/\/` で参照する図が保存されている$/, function (this: AssertWorld) {
  saveDiagram(this, [iconCell('ai', 'icon://science/brain-circuit#4f46e5'), iconCell('cloud', 'icon://weather/cloud')])
  useCaller(this, async (name, input) => {
    if (name === drawioExportTool.name) return await callBuiltServer(this, name, input)
    const client = await connectInProcess(this)
    return await client.callTool({ name, arguments: localizeInput(this, input) })
  })
})

Given(/^`\/work\/flow\.drawio` に、`(icon:\/\/[^`]+)` を参照する図が保存されている$/, function (this: AssertWorld, reference: string) {
  saveDiagram(this, [iconCell('missing', reference)])
  useInProcess(this)
})

Given(/^`\/work\/flow\.drawio` の図に、textlint の規則の 1 つだけに違反するラベルが 3 つと、違反しないラベルが 1 つある$/, function (this: AssertWorld) {
  saveDiagram(this, [...VIOLATING_LABELS, CLEAN_LABEL].map((label, index) => cell(`n${String(index + 1)}`, label, 40 + index * 100)))
  useInProcess(this)
})

Given(/^テーマを参照する Slidev のプロジェクト `\/work\/talk` に、図 `public\/flow\.drawio` が保存されている$/, async function (this: AssertWorld) {
  const project = await createProjectDirectory(this)
  placeDiagram(this)
  mkdirSync(path.join(project, 'public'), { recursive: true })
  copyFileSync(inWork(this, DIAGRAM), path.join(project, 'public', 'flow.drawio'))
  useInProcess(this)
})

Given(/^`\/work\/missing\.drawio` が存在しない$/, function (this: AssertWorld) {
  placeDiagram(this)
  useInProcess(this)
  assert.equal(existsSync(inWork(this, '/work/missing.drawio')), false)
})

Given('Chromium がインストールされている', async function () {
  const browser = await launchChromium()
  await browser.close()
})

Given('Chromium がインストールされていない', async function (this: AssertWorld) {
  await serveWithDoubles(this, { installed: false })
})

Given('Chromium はインストールされているが、PNG の描画が失敗する', async function (this: AssertWorld) {
  await serveWithDoubles(this, { installed: true })
})

Then(/^`\/work\/flow\.drawio\.html` が作成され、ブラウザで開くと、図を表示する draw\.io の URL へ移動する$/, async function (this: AssertWorld) {
  const browser = await launchChromium()
  try {
    const page = await browser.newPage()
    await page.route(`${VIEWER_ORIGIN}**`, route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>draw.io</title>' }))
    await page.goto(pathToFileURL(inWork(this, HTML)).href)
    await page.waitForURL(url => url.href.startsWith(VIEWER_ORIGIN))
    assert.equal(diagramInUrl(page.url()), savedDiagram(this))
  }
  finally {
    await browser.close()
  }
})

Then(/^`\/work\/flow\.drawio\.png` が作成され、図が描画されている$/, function (this: AssertWorld) {
  const png = readFileSync(inWork(this, PNG))
  this.attach(png, { mediaType: 'image/png', fileName: path.basename(PNG) })
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)]
  assert.deepEqual(
    { signature: png.subarray(0, 8).toString('hex'), sized: width > 0 && height > 0, drawn: png.byteLength > DRAWN_PNG_MIN_BYTES },
    { signature: PNG_SIGNATURE, sized: true, drawn: true },
    `${String(width)}×${String(height)}、${String(png.byteLength)} バイト`,
  )
})

// PNG のチャンクは、長さ（4 バイト）・種類（4 バイト）・データ・CRC（4 バイト）の順に並ぶ
function embeddedSource(png: Buffer): string | undefined {
  const keyword = 'mxfile\0'
  let offset = 8
  while (offset < png.length) {
    const length = png.readUInt32BE(offset)
    const data = png.subarray(offset + 8, offset + 8 + length).toString('latin1')
    if (png.toString('latin1', offset + 4, offset + 8) === 'tEXt' && data.startsWith(keyword)) return decodeURIComponent(data.slice(keyword.length))
    offset += length + 12
  }
  return undefined
}

Then(/^`\/work\/flow\.drawio\.png` に図の元データが埋め込まれている$/, function (this: AssertWorld) {
  const png = readFileSync(inWork(this, PNG))
  assert.equal(embeddedSource(png), savedDiagram(this))
})

Then('結果の `file` が HTML のパス、`png` が PNG のパス、`pngFailed` が `false` になる', function (this: AssertWorld) {
  const { file, png, pngFailed } = structuredOf(this)
  assert.deepEqual({ file, png, pngFailed }, { file: inWork(this, HTML), png: inWork(this, PNG), pngFailed: false }, JSON.stringify(structuredOf(this)))
})

Then(/^結果の `url` が、入力の図を表示する `https:\/\/app\.diagrams\.net\/` の URL になる$/, function (this: AssertWorld) {
  // サーバは、XML のコメントを削除して URL に含める
  const { url } = structuredOf(this)
  assert.equal(diagramInUrl(String(url)), savedDiagram(this).trim().split(DIAGRAM_COMMENT).join(''))
})

Then(/^結果に `file` と `png` が無く、`\/work` に新しいファイルが作成されない$/, function (this: AssertWorld) {
  const structured = structuredOf(this)
  assert.deepEqual(
    { file: 'file' in structured, png: 'png' in structured, files: readdirSync(this.childCwd) },
    { file: false, png: false, files: [path.basename(DIAGRAM)] },
  )
})

Then(/^結果の `url` に含まれる図では、`icon:\/\/` の参照がすべてアイコンの画像のデータに変換されている$/, function (this: AssertWorld) {
  const xml = diagramInUrl(String(structuredOf(this)['url']))
  assert.deepEqual({ references: xml.split('icon://').length - 1, images: xml.split('image=data:image/svg+xml').length - 1 }, { references: 0, images: 2 }, xml)
})

Then(/^`\/work\/flow\.drawio\.html` が作成され、`\/work\/flow\.drawio\.png` は作成されない$/, function (this: AssertWorld) {
  assert.deepEqual(presence(this, HTML, PNG), { [HTML]: true, [PNG]: false })
})

Then('結果の `file` が HTML のパスになり、結果に `png`・`pngFailed`・`warnings` が無い', function (this: AssertWorld) {
  const structured = structuredOf(this)
  assert.deepEqual(
    { file: structured['file'], unexpected: Object.keys(structured).filter(key => ['png', 'pngFailed', 'warnings'].includes(key)) },
    { file: inWork(this, HTML), unexpected: [] },
    JSON.stringify(structured),
  )
})

Then('結果はエラーにならず、`png` が `null`、`pngFailed` が `true` になる', function (this: AssertWorld) {
  const { png, pngFailed } = structuredOf(this)
  // eslint-disable-next-line unicorn/no-null -- PNG を作成できないと、png は null になる
  assert.deepEqual({ isError: resultOf(this)['isError'] === true, png, pngFailed }, { isError: false, png: null, pngFailed: true })
})

Then(/^`(\/work\/[^`]+\.svg)` では、`icon:\/\/` の参照がすべてアイコンの画像のデータに変換されている$/, function (this: AssertWorld, file: string) {
  const svg = readFileSync(inWork(this, file), 'utf8')
  this.attach(svg, { mediaType: 'image/svg+xml', fileName: path.basename(file) })
  assert.deepEqual({ references: svg.split('icon://').length - 1, images: svg.match(/<image\s[^>]*href="data:image\/svg\+xml/g)?.length ?? 0 }, { references: 0, images: 2 })
})

export function warningsOf(world: AssertWorld): readonly unknown[] {
  const warnings = structuredOf(world)['warnings']
  if (!Array.isArray(warnings)) throw new TypeError(`warnings がありません: ${JSON.stringify(structuredOf(world))}`)
  return warnings
}

Then('結果の `warnings` が、PNG の作成に失敗した理由の 1 件だけになる', function (this: AssertWorld) {
  assert.deepEqual(warningsOf(this).map(warning => String(warning).includes(RENDER_FAILURE)), [true], JSON.stringify(warningsOf(this)))
})

function violationsOf(world: AssertWorld): readonly Readonly<Record<string, unknown>>[] {
  const violations = structuredOf(world)['violations']
  if (!Array.isArray(violations)) throw new TypeError(`violations がありません: ${JSON.stringify(resultOf(world))}`)
  return violations.filter(violation => isRecord(violation))
}

Then(/^結果の `detail` に、`([^`]+)` がある$/, function (this: AssertWorld, text: string) {
  const { detail } = structuredOf(this)
  assert.ok(String(detail).includes(text), JSON.stringify(resultOf(this)))
})

Then('結果の `violations` が 3 件になり、それぞれに、違反するラベルの図形・規則の名前・違反の内容・ラベルの文がある', function (this: AssertWorld) {
  assert.deepEqual(
    violationsOf(this).map(({ item, ruleId, message, text }) => ({ item, ruleId, text, described: typeof message === 'string' && message !== '' })),
    VIOLATING_LABELS.map((text, index) => ({ item: `mxCell id="n${String(index + 1)}"`, ruleId: RULE_ID, text, described: true })),
  )
})

Then('結果の `violations` に、違反しないラベルが含まれない', function (this: AssertWorld) {
  assert.deepEqual(violationsOf(this).filter(({ item, text }) => item === 'mxCell id="n4"' || text === CLEAN_LABEL), [])
})

Then(/^`(\/work\/[^`]+)` と `(\/work\/[^`]+)` は作成されない$/, function (this: AssertWorld, first: string, second: string) {
  assert.deepEqual(presence(this, first, second), { [first]: false, [second]: false })
})

Then('結果の `theme` に、`source` の値 `project` と、プロジェクトの参照するテーマの名前が記載される', function (this: AssertWorld) {
  const { theme } = structuredOf(this)
  assert.ok(isRecord(theme), JSON.stringify(resultOf(this)))
  assert.deepEqual({ source: theme['source'], name: theme['name'] }, { source: 'project', name: THEME_PACKAGE })
})

Then('結果の `file` が HTML のパスになる', function (this: AssertWorld) {
  assert.equal(structuredOf(this)['file'], inWork(this, '/work/out/architecture.html'))
})

Then('結果の `png` が PNG のパスになる', function (this: AssertWorld) {
  assert.equal(structuredOf(this)['png'], inWork(this, '/work/out/architecture.png'))
})

Then('結果の `pngFailed` が `false` になる', function (this: AssertWorld) {
  assert.equal(structuredOf(this)['pngFailed'], false)
})
