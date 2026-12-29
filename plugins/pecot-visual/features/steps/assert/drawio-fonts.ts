/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import type { capturePng } from '../../../cli/src/infra/drawio/screenshot.js'
import { launchChromium } from '../../../cli/src/infra/playwright/launch.js'
import { saveDiagram, useBuiltServer, warningsOf } from './drawio-html-png.js'
import { inWork } from './in-process-server.js'

const PNG = '/work/flow.drawio.png'
const LABEL = 'Quarterly sales report'
const FONT_SIZE = 18
// drawio_create は、図の 1px を画像の 2px で描画する
const DEVICE_SCALE_FACTOR = 2
const WIDTH_TOLERANCE = 2
const FONT_WARNING = 'cannot load the theme font'

type Browser = Awaited<ReturnType<NonNullable<Parameters<typeof capturePng>[3]>>>
type Page = Awaited<ReturnType<Browser['newPage']>>

function saveTheme(world: AssertWorld, directory: string, fonts: Readonly<{ body: string, eastAsian?: string }>): void {
  const theme = inWork(world, directory)
  mkdirSync(theme, { recursive: true })
  writeFileSync(path.join(theme, 'package.json'), JSON.stringify({ name: 'slidev-theme-pecotv-test-fonts', version: '0.0.0' }))
  writeFileSync(path.join(theme, 'pecot-theme.json'), JSON.stringify({
    schema: 1,
    fonts: { body: [fonts.body], ...(fonts.eastAsian !== undefined && { eastAsian: fonts.eastAsian }) },
    fontSizes: { heading: 18, headingSm: 15, body: 14, bodySm: 11, label: 10 },
  }))
}

// ラベルの文字だけを赤で描画し、画像から文字の幅を読み取れるようにする
function labelCell(label: string, fonts: readonly string[]): string {
  const style = `rounded=0;whiteSpace=wrap;html=1;fontSize=${String(FONT_SIZE)};fontColor=#ff0000;fillColor=#ffffff;strokeColor=#808080;fontFamily=${[...fonts, 'sans-serif'].join(', ')};`
  return `<mxCell id="label" value="${label}" style="${style}" vertex="1" parent="1"><mxGeometry x="40" y="40" width="360" height="80" as="geometry"/></mxCell>`
}

function assertNotInstalled(font: string): void {
  const listed = spawnSync('fc-list', [`:family=${font}`], { encoding: 'utf8' })
  if (listed.status !== 0) throw new Error(`fc-list が失敗しました: ${listed.stderr}`)
  assert.equal(listed.stdout.trim(), '', `実行環境に ${font} がインストールされています`)
}

Given(/^`(\/work\/theme)` に、本文の書体を `([^`]+)` と宣言したテーマがある$/, function (this: AssertWorld, directory: string, body: string) {
  saveTheme(this, directory, { body })
})

Given(/^`(\/work\/theme)` に、本文の書体を `([^`]+)`、日本語の書体を `([^`]+)` と宣言したテーマがある$/, function (this: AssertWorld, directory: string, body: string, eastAsian: string) {
  saveTheme(this, directory, { body, eastAsian })
})

Given(/^実行環境に、書体 `([^`]+)` がインストールされていない$/, function (font: string) {
  assertNotInstalled(font)
})

Given(/^Google Fonts と実行環境のどちらにも、書体 `([^`]+)` が無い$/, async function (font: string) {
  assertNotInstalled(font)
  const browser = await launchChromium()
  try {
    const page = await browser.newPage()
    const response = await page.goto(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(font)}`)
    assert.equal(response?.status(), 400, `Google Fonts に ${font} があります`)
  }
  finally {
    await browser.close()
  }
})

Given(/^`\/work\/flow\.drawio` に、書体に `([^`]+)` を指定したラベル `([^`]+)` の図が保存されている$/, function (this: AssertWorld, font: string, label: string) {
  saveDiagram(this, [labelCell(label, [font])])
  useBuiltServer(this)
})

Given(/^`\/work\/flow\.drawio` に、書体に `([^`]+)` を指定した図が保存されている$/, function (this: AssertWorld, font: string) {
  saveDiagram(this, [labelCell(LABEL, [font])])
  useBuiltServer(this)
})

Given(/^`\/work\/flow\.drawio` に、書体に `([^`]+)` と `([^`]+)` を指定した日本語のラベルの図が保存されている$/, function (this: AssertWorld, first: string, second: string) {
  saveDiagram(this, [labelCell('四半期の売上 report', [first, second])])
  useBuiltServer(this)
})

// 画像にある赤い文字の左端から右端までの幅。ブラウザの中で画像の画素を読む
async function inkWidth(page: Page, png: Buffer): Promise<number> {
  const width: unknown = await page.evaluate(`(async () => {
    const image = new Image()
    image.src = 'data:image/png;base64,${png.toString('base64')}'
    await image.decode()
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    const { data } = context.getImageData(0, 0, image.width, image.height)
    const columns = []
    for (let index = 0; index < data.length; index += 4) if (data[index] - data[index + 1] > 80) columns.push((index / 4) % image.width)
    return columns.reduce((a, b) => Math.max(a, b), 0) - columns.reduce((a, b) => Math.min(a, b), image.width)
  })()`)
  return Number(width)
}

async function renderedLabel(page: Page, family: string): Promise<Buffer> {
  await page.setContent(
    `<!doctype html><style>@import url('https://fonts.googleapis.com/css2?family=Caveat');body{margin:20px;background:#fff}span{font:${String(FONT_SIZE)}px ${family};color:#f00}</style><span>${LABEL}</span>`,
    { waitUntil: 'load' },
  )
  await page.evaluate('document.fonts.ready.then(() => true)')
  return await page.screenshot()
}

Then(/^`\/work\/flow\.drawio\.png` のラベルの幅が、`([^`]+)` で表示した同じ文字の幅と一致する$/, async function (this: AssertWorld, font: string) {
  const png = readFileSync(inWork(this, PNG))
  this.attach(png, { mediaType: 'image/png', fileName: path.basename(PNG) })
  const browser = await launchChromium()
  try {
    const page = await browser.newPage({ deviceScaleFactor: DEVICE_SCALE_FACTOR })
    const drawn = await inkWidth(page, png)
    const expected = await inkWidth(page, await renderedLabel(page, `"${font}"`))
    const fallback = await inkWidth(page, await renderedLabel(page, 'sans-serif'))
    // 代わりの書体の幅とも比べ、書体が違えば幅が変わる文字で確認していることを示す
    assert.deepEqual(
      { matches: Math.abs(drawn - expected) <= WIDTH_TOLERANCE, differsFromFallback: Math.abs(expected - fallback) > WIDTH_TOLERANCE * 10 },
      { matches: true, differsFromFallback: true },
      `PNG の幅 ${String(drawn)}、${font} の幅 ${String(expected)}、代わりの書体の幅 ${String(fallback)}`,
    )
  }
  finally {
    await browser.close()
  }
})

function fontWarnings(world: AssertWorld): readonly string[] {
  return warningsOf(world).map(String).filter(warning => warning.includes(FONT_WARNING))
}

Then(/^結果の `warnings` に、`([^`]+)` を読み込めず、代わりの書体で PNG を描画したことを知らせる文がある$/, function (this: AssertWorld, font: string) {
  assert.deepEqual(
    fontWarnings(this).filter(warning => warning.includes(`"${font}"`)).map(warning => warning.includes('fallback font')),
    [true],
    JSON.stringify(warningsOf(this)),
  )
})

Then(/^結果の `warnings` の書体の警告に、`([^`]+)` が無い$/, function (this: AssertWorld, font: string) {
  assert.deepEqual(fontWarnings(this).filter(warning => warning.includes(font)), [])
})
/* eslint-enable security/detect-non-literal-fs-filename */
