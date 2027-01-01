/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { decodeData } from '../../../cli/src/domain/drawio/url.js'
import { launchChromium } from '../../../cli/src/infra/playwright/launch.js'
import { drawioCreateTool, drawioCreateToolDefaultDependencies, handleDrawioCreate } from '../../../cli/src/mcp/tools/drawio-create.js'
import { drawioExportTool } from '../../../cli/src/mcp/tools/drawio-export.js'
import { connectInProcess, inWork, localizeInput, placeDiagram, useInProcess } from './in-process-server.js'
import { invokeTool, isRecord, resultOf, structuredOf, useCaller } from './tool-call.js'
import type { ToolCallResult } from './tool-call.js'
import { CALL_TIMEOUT_MS, createProjectDirectory, withServer } from './visual.js'

const THEME_PACKAGE = 'slidev-theme-pecotv-test-declared'
const DIAGRAM = '/work/flow.drawio'
const OUTPUT_DIRECTORY = '/work/out'
const THEME = '/work/theme'
const VIEWER_ORIGIN = 'https://app.diagrams.net/'
const PNG_SIGNATURE = '89504e470d0a1a0a'
// 単色の空の画像は、圧縮すると 1 KB に満たない
const DRAWN_PNG_MIN_BYTES = 2000
// 共有の図 minimal.drawio に含まれるコメント
const DIAGRAM_COMMENT = '<!-- comment to be stripped -->'
const RENDER_FAILURE = '描画の失敗のテストダブル'
const MISSING_ICON = 'NoSuch/missing-icon'
const RULE_ID = 'no-ai-hype-expressions'
// 違反する文を完成形でソースに残さないように、語を分けて組み立てる
const VIOLATING_LABELS = ['基盤', '仕組み', '設計'].map(noun => ['ゲーム', 'チェンジャー', `となる${noun}です。`].join(''))
const CLEAN_LABEL = '処理の流れを説明します。'

const sources = new WeakMap<AssertWorld, string>()
const outputDirectories = new WeakMap<AssertWorld, string>()
// 直前の呼び出しで指定した HTML か SVG の出力先
const outputs = new WeakMap<AssertWorld, string>()

/**
When の step が変換する図のパス。指定しなければ /work/flow.drawio
*/
export function diagramOf(world: AssertWorld): string {
  return sources.get(world) ?? DIAGRAM
}

export function useDiagram(world: AssertWorld, file: string): void {
  sources.set(world, file)
}

export function outputOf(world: AssertWorld): string {
  const output = outputs.get(world)
  if (output === undefined) throw new Error('先に When で出力先を指定してください')
  return output
}

function outputIn(world: AssertWorld, name: string): string {
  return path.posix.join(outputDirectories.get(world) ?? '/work', name)
}

/**
出力先を指定して、図を変換するツールを呼び出す
*/
export async function writeDiagram(world: AssertWorld, tool: string, output: string, options: Readonly<Record<string, unknown>> = {}): Promise<void> {
  outputs.set(world, output)
  await invokeTool(world, tool, { input_path: diagramOf(world), out_path: output, ...options })
}

function htmlPath(world: AssertWorld): string {
  return inWork(world, outputOf(world))
}

export function pngPath(world: AssertWorld): string {
  return htmlPath(world).replace(/\.html$/, '.png')
}

function cell(id: string, value: string, y: number): string {
  return `<mxCell id="${id}" value="${value}" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#ffffff;strokeColor=#4f46e5;fontFamily=sans-serif;" vertex="1" parent="1">`
    + `<mxGeometry x="40" y="${String(y)}" width="240" height="80" as="geometry"/></mxCell>`
}

function labelCell(label: string, index: number): string {
  return cell(`n${String(index + 1)}`, label, 40 + index * 100)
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

Given('日本語のラベルを含む draw.io の図が保存されている', function (this: AssertWorld) {
  saveDiagram(this, [cell('title', '実描画の確認', 40), cell('box', '日本語テキストを含む図形', 160)])
  useBuiltServer(this)
})

// フォントと折り返しの警告の対象にならない図
Given('警告の対象にならない draw.io の図が保存されている', function (this: AssertWorld) {
  saveDiagram(this, [cell('box', '受付', 40)])
  useInProcess(this)
})

Given('draw.io の図が、pecot-visual に同梱のアイコンを `icon:\\/\\/` で参照している', function (this: AssertWorld) {
  saveDiagram(this, [iconCell('ai', 'icon://science/brain-circuit#4f46e5'), iconCell('cloud', 'icon://weather/cloud')])
  useCaller(this, async (name, input) => {
    if (name === drawioExportTool.name) return await callBuiltServer(this, name, input)
    const client = await connectInProcess(this)
    return await client.callTool({ name, arguments: localizeInput(this, input) })
  })
})

Given('draw.io の図が、存在しないアイコンを `icon:\\/\\/` で参照している', function (this: AssertWorld) {
  saveDiagram(this, [iconCell('missing', `icon://${MISSING_ICON}`)])
  useInProcess(this)
})

Given('draw.io の図に、textlint の規則に違反するラベルが 3 つある', function (this: AssertWorld) {
  saveDiagram(this, VIOLATING_LABELS.map((label, index) => labelCell(label, index)))
  useInProcess(this)
})

Given('同じ図に、textlint の規則に違反しないラベルが 1 つある', function (this: AssertWorld) {
  saveDiagram(this, [...VIOLATING_LABELS, CLEAN_LABEL].map((label, index) => labelCell(label, index)))
})

Given('テーマを参照する Slidev のプロジェクトに、draw.io の図が保存されている', async function (this: AssertWorld) {
  const project = await createProjectDirectory(this)
  placeDiagram(this)
  mkdirSync(path.join(project, 'public'), { recursive: true })
  copyFileSync(inWork(this, DIAGRAM), path.join(project, 'public', 'flow.drawio'))
  useDiagram(this, '/work/talk/public/flow.drawio')
  useInProcess(this)
})

Given('変換する図のファイルが存在しない', function (this: AssertWorld) {
  placeDiagram(this)
  useDiagram(this, '/work/missing.drawio')
  useInProcess(this)
  const diagram = inWork(this, diagramOf(this))
  assert.equal(existsSync(diagram), false)
})

Given('図の出力先のディレクトリがある', function (this: AssertWorld) {
  mkdirSync(inWork(this, OUTPUT_DIRECTORY), { recursive: true })
  outputDirectories.set(this, OUTPUT_DIRECTORY)
})

Given('利用者の環境に、Chromium がインストールされている', async function () {
  const browser = await launchChromium()
  await browser.close()
})

Given('利用者の環境に、Chromium がインストールされていない', async function (this: AssertWorld) {
  await serveWithDoubles(this, { installed: false })
})

Given('PNG の描画が失敗する', async function (this: AssertWorld) {
  await serveWithDoubles(this, { installed: true })
})

// ---- 図の変換 ----

When('エージェントが、図を HTML と PNG に変換する', async function (this: AssertWorld) {
  await writeDiagram(this, drawioCreateTool.name, `${diagramOf(this)}.html`)
})

When('エージェントが、テーマを指定して、図を HTML と PNG に変換する', async function (this: AssertWorld) {
  await writeDiagram(this, drawioCreateTool.name, `${diagramOf(this)}.html`, { theme: THEME })
})

When('エージェントが、図を HTML だけに変換する', async function (this: AssertWorld) {
  await writeDiagram(this, drawioCreateTool.name, `${diagramOf(this)}.html`, { png: false })
})

When('エージェントが、出力先を指定せずに、図を変換する', async function (this: AssertWorld) {
  await invokeTool(this, drawioCreateTool.name, { input_path: diagramOf(this) })
})

When(/^エージェントが、出力先に `([^`]+)` を指定して、図を(変換する|書き出す)$/, async function (this: AssertWorld, name: string, action: string) {
  await writeDiagram(this, action === '変換する' ? drawioCreateTool.name : drawioExportTool.name, outputIn(this, name))
})

// ---- 作成したファイル ----

Then(/^出力先のディレクトリに、`([^`]+)` が作成される$/, function (this: AssertWorld, name: string) {
  const file = inWork(this, outputIn(this, name))
  assert.ok(existsSync(file), JSON.stringify(resultOf(this)))
})

Then('ブラウザで開くと draw.io で図を表示する HTML が作成される', async function (this: AssertWorld) {
  const browser = await launchChromium()
  try {
    const page = await browser.newPage()
    await page.route(`${VIEWER_ORIGIN}**`, route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>draw.io</title>' }))
    await page.goto(pathToFileURL(htmlPath(this)).href)
    await page.waitForURL(url => url.href.startsWith(VIEWER_ORIGIN))
    assert.equal(diagramInUrl(page.url()), savedDiagram(this))
  }
  finally {
    await browser.close()
  }
})

Then('図を表示する HTML が作成される', function (this: AssertWorld) {
  assert.ok(existsSync(htmlPath(this)), JSON.stringify(resultOf(this)))
})

Then('図を描画した PNG が、HTML と拡張子だけが異なる名前で作成される', function (this: AssertWorld) {
  const png = readFileSync(pngPath(this))
  this.attach(png, { mediaType: 'image/png', fileName: path.basename(pngPath(this)) })
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)]
  assert.deepEqual(
    { signature: png.subarray(0, 8).toString('hex'), sized: width > 0 && height > 0, drawn: png.byteLength > DRAWN_PNG_MIN_BYTES },
    { signature: PNG_SIGNATURE, sized: true, drawn: true },
    `${String(width)}×${String(height)}、${String(png.byteLength)} バイト`,
  )
})

Then('PNG が作成される', function (this: AssertWorld) {
  const { pngFailed } = structuredOf(this)
  assert.deepEqual({ pngFailed, created: existsSync(pngPath(this)) }, { pngFailed: false, created: true }, JSON.stringify(resultOf(this)))
})

Then('PNG は作成されない', function (this: AssertWorld) {
  assert.equal(existsSync(pngPath(this)), false)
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

Then('PNG に、図の元データが埋め込まれている', function (this: AssertWorld) {
  const png = readFileSync(pngPath(this))
  assert.equal(embeddedSource(png), savedDiagram(this))
})

// ---- 変換の結果 ----

Then('作成した HTML のパスが返る', function (this: AssertWorld) {
  assert.equal(structuredOf(this)['file'], htmlPath(this))
})

Then('作成した PNG のパスが返る', function (this: AssertWorld) {
  const { png, pngFailed } = structuredOf(this)
  assert.deepEqual({ png, pngFailed }, { png: pngPath(this), pngFailed: false }, JSON.stringify(structuredOf(this)))
})

Then('図を表示する draw.io の URL が返る', function (this: AssertWorld) {
  // サーバは、XML のコメントを削除して URL に含める
  const { url, ...rest } = structuredOf(this)
  assert.deepEqual(
    { diagram: diagramInUrl(String(url)), file: 'file' in rest, png: 'png' in rest },
    { diagram: savedDiagram(this).trim().split(DIAGRAM_COMMENT).join(''), file: false, png: false },
  )
})

Then('draw.io の URL に含まれる図では、`icon:\\/\\/` の参照がすべてアイコンの画像のデータに変換されている', function (this: AssertWorld) {
  const xml = diagramInUrl(String(structuredOf(this)['url']))
  assert.deepEqual({ references: xml.split('icon://').length - 1, images: xml.split('image=data:image/svg+xml').length - 1 }, { references: 0, images: 2 }, xml)
})

Then('作成した HTML のパスだけが返る', function (this: AssertWorld) {
  const { file, png, pngFailed } = structuredOf(this)
  assert.deepEqual({ file, png, pngFailed }, { file: htmlPath(this), png: undefined, pngFailed: undefined }, JSON.stringify(structuredOf(this)))
})

Then('警告は返らない', function (this: AssertWorld) {
  assert.equal('warnings' in structuredOf(this), false, JSON.stringify(structuredOf(this)))
})

/**
PNG を作成できなかったことを、成功の結果で知らせている
*/
export function assertPngFailed(world: AssertWorld): void {
  const { png, pngFailed } = structuredOf(world)
  // eslint-disable-next-line unicorn/no-null -- PNG を作成できないと、png は null になる
  assert.deepEqual({ png, pngFailed }, { png: null, pngFailed: true })
}

export function warningsOf(world: AssertWorld): readonly unknown[] {
  const warnings = structuredOf(world)['warnings']
  if (!Array.isArray(warnings)) throw new TypeError(`warnings がありません: ${JSON.stringify(structuredOf(world))}`)
  return warnings
}

Then('PNG の作成に失敗した理由だけが、警告に記載される', function (this: AssertWorld) {
  assertPngFailed(this)
  assert.deepEqual(warningsOf(this).map(warning => String(warning).includes(RENDER_FAILURE)), [true], JSON.stringify(warningsOf(this)))
})

function violationsOf(world: AssertWorld): readonly Readonly<Record<string, unknown>>[] {
  const violations = structuredOf(world)['violations']
  if (!Array.isArray(violations)) throw new TypeError(`violations がありません: ${JSON.stringify(resultOf(world))}`)
  return violations.filter(violation => isRecord(violation))
}

Then('存在しないアイコンの名前が返る', function (this: AssertWorld) {
  const { detail } = structuredOf(this)
  assert.ok(String(detail).includes(MISSING_ICON), JSON.stringify(resultOf(this)))
})

Then('違反する 3 つのラベルの図形・規則・違反の内容・文が返る', function (this: AssertWorld) {
  assert.deepEqual(
    violationsOf(this).map(({ item, ruleId, message, text }) => ({ item, ruleId, text, described: typeof message === 'string' && message !== '' })),
    VIOLATING_LABELS.map((text, index) => ({ item: `mxCell id="n${String(index + 1)}"`, ruleId: RULE_ID, text, described: true })),
  )
})

Then('違反しないラベルは、違反として返らない', function (this: AssertWorld) {
  assert.deepEqual(violationsOf(this).filter(({ item, text }) => item === 'mxCell id="n4"' || text === CLEAN_LABEL), [])
})

function themeOf(world: AssertWorld): Readonly<Record<string, unknown>> {
  const { theme } = structuredOf(world)
  assert.ok(isRecord(theme), JSON.stringify(resultOf(world)))
  return theme
}

Then('フォントの確認に使用したテーマとして、プロジェクトのテーマが返る', function (this: AssertWorld) {
  assert.equal(themeOf(this)['name'], THEME_PACKAGE)
})

Then('テーマの取得元として、Slidev のプロジェクトが返る', function (this: AssertWorld) {
  assert.equal(themeOf(this)['source'], 'project')
})
