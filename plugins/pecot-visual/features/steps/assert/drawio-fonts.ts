/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import type { capturePng } from '../../../cli/src/infra/drawio/screenshot.js'
import { launchChromium } from '../../../cli/src/infra/playwright/launch.js'
import { pngPath, saveDiagram, useBuiltServer, warningsOf } from './drawio-html-png.js'
import { inWork } from './in-process-server.js'

const THEME = '/work/theme'
// Google Fonts にある書体と、どこにも無い書体
const PUBLISHED_FONT = 'Caveat'
const UNPUBLISHED_FONTS: ReadonlyMap<string, string> = new Map([['body', 'Test Sans'], ['eastAsian', 'Test Sans JP']])
const LABEL = 'Quarterly sales report'
const FONT_SIZE = 18
// drawio_create は、図の 1px を画像の 2px で描画する
const DEVICE_SCALE_FACTOR = 2
const WIDTH_TOLERANCE = 2
const FONT_WARNING = 'cannot load the theme font'

type Browser = Awaited<ReturnType<NonNullable<Parameters<typeof capturePng>[3]>>>
type Page = Awaited<ReturnType<Browser['newPage']>>

type FontRole = '本文' | '日本語'
interface ThemeFonts { readonly body?: string, readonly eastAsian?: string }

const themeFonts = new WeakMap<AssertWorld, ThemeFonts>()

function fontOf(world: AssertWorld, role: FontRole): string {
  const fonts = themeFonts.get(world)
  const font = role === '本文' ? fonts?.body : fonts?.eastAsian
  if (font === undefined) throw new Error(`先に Given で、テーマの${role}の書体を宣言してください`)
  return font
}

function declareFonts(world: AssertWorld, declared: ThemeFonts): void {
  const fonts = { ...themeFonts.get(world), ...declared }
  themeFonts.set(world, fonts)
  const theme = inWork(world, THEME)
  mkdirSync(theme, { recursive: true })
  writeFileSync(path.join(theme, 'package.json'), JSON.stringify({ name: 'slidev-theme-pecotv-test-fonts', version: '0.0.0' }))
  writeFileSync(path.join(theme, 'pecot-theme.json'), JSON.stringify({
    schema: 1,
    fonts: { ...(fonts.body !== undefined && { body: [fonts.body] }), ...(fonts.eastAsian !== undefined && { eastAsian: fonts.eastAsian }) },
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

Given(/^テーマが、(本文|日本語)の書体に、公開されて(いる|いない)書体を宣言している$/, function (this: AssertWorld, role: FontRole, published: string) {
  const key = role === '本文' ? 'body' : 'eastAsian'
  declareFonts(this, { [key]: published === 'いる' ? PUBLISHED_FONT : UNPUBLISHED_FONTS.get(key) })
})

Given('本文の書体が、実行環境にインストールされていない', function (this: AssertWorld) {
  assertNotInstalled(fontOf(this, '本文'))
})

Given(/^(本文|日本語)の書体が、インターネットと実行環境のどちらにも無い$/, async function (this: AssertWorld, role: FontRole) {
  const font = fontOf(this, role)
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

Given('draw.io の図のラベルに、本文の書体が指定されている', function (this: AssertWorld) {
  saveDiagram(this, [labelCell(LABEL, [fontOf(this, '本文')])])
  useBuiltServer(this)
})

Given('draw.io の図の日本語のラベルに、本文の書体と日本語の書体が指定されている', function (this: AssertWorld) {
  saveDiagram(this, [labelCell('四半期の売上 report', [fontOf(this, '本文'), fontOf(this, '日本語')])])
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
    `<!doctype html><style>@import url('https://fonts.googleapis.com/css2?family=${PUBLISHED_FONT}');body{margin:20px;background:#fff}span{font:${String(FONT_SIZE)}px ${family};color:#f00}</style><span>${LABEL}</span>`,
    { waitUntil: 'load' },
  )
  await page.evaluate('document.fonts.ready.then(() => true)')
  return await page.screenshot()
}

// 書体が同じなら、同じ文字の幅が一致する
Then('PNG のラベルが、本文の書体で描画される', async function (this: AssertWorld) {
  const font = fontOf(this, '本文')
  const png = readFileSync(pngPath(this))
  this.attach(png, { mediaType: 'image/png', fileName: path.basename(pngPath(this)) })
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

Then(/^(本文|日本語)の書体の代わりにほかの書体で描画したことが、警告に記載される$/, function (this: AssertWorld, role: FontRole) {
  assert.deepEqual(
    fontWarnings(this).filter(warning => warning.includes(`"${fontOf(this, role)}"`)).map(warning => warning.includes('fallback font')),
    [true],
    JSON.stringify(warningsOf(this)),
  )
})

Then('本文の書体は、書体の警告に記載されない', function (this: AssertWorld) {
  assert.deepEqual(fontWarnings(this).filter(warning => warning.includes(fontOf(this, '本文'))), [])
})
/* eslint-enable security/detect-non-literal-fs-filename */
