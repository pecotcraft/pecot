/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { drawioExportDefaultDependencies } from '../../../cli/src/commands/drawio/export.js'
import { exportViaEmbed } from '../../../cli/src/infra/drawio/screenshot.js'
import { launchChromium } from '../../../cli/src/infra/playwright/launch.js'
import { chromiumDefaultDependencies } from '../../../cli/src/mcp/tools/_shared.js'
import { drawioExportTool, handleDrawioExport } from '../../../cli/src/mcp/tools/drawio-export.js'
import type { DrawioExportToolDependencies } from '../../../cli/src/mcp/tools/drawio-export.js'
import { diagramOf, outputOf, useDiagram, writeDiagram } from './drawio-html-png.js'
import { inWork, localizeInput } from './in-process-server.js'
import { invokeTool, resultOf, structuredOf, useCaller } from './tool-call.js'
import { CALL_TIMEOUT_MS, withServer } from './visual.js'

const DIAGRAM = '/work/diagram.drawio'
const PREVIOUS_PDF = '%PDF-previous'
const JAPANESE_FONT = 'Noto Sans CJK JP'
// pdffonts が表示する、サブセットの接頭辞の後ろの名前
const JAPANESE_FONT_IN_PDF = 'NotoSansCJKjp'
const FONT_FAMILY = 'Inter, Noto Sans JP, sans-serif'
// CSS の px (96 dpi) を PDF の pt (72 dpi) に換算する係数
const PT_PER_PX = 0.75
// Chromium は用紙の大きさを丸める。A4 で出力された場合を区別できる幅で許す
const MEDIA_BOX_TOLERANCE_PT = 1
const SLOW_START_MS = 4000
const DOUBLED_SVG = '<svg xmlns="http://www.w3.org/2000/svg" style="color-scheme: light dark;" width="201px" height="121px"><rect width="200" height="120"/></svg>'
// init を 1 度だけ送り、load と export に応答する draw.io の画面のテストダブル
const DOUBLED_EMBED = `<!doctype html><html><body><script>
const send = (message) => parent.postMessage(JSON.stringify(message), '*')
addEventListener('message', (event) => {
  const message = JSON.parse(String(event.data))
  if (message.action === 'load') send({ event: 'load' })
  else if (message.action === 'export') send({ event: 'export', data: 'data:image/svg+xml;base64,' + btoa(${JSON.stringify(DOUBLED_SVG)}) })
})
send({ event: 'init' })
</script></body></html>`

interface ExportState {
  readonly labels: readonly string[]
  // undefined なら、build したサーバに接続して呼び出す
  dependencies: DrawioExportToolDependencies | undefined
  elapsedMs: number
}

const states = new WeakMap<AssertWorld, ExportState>()

function stateOf(world: AssertWorld): ExportState {
  const state = states.get(world)
  if (state === undefined) throw new Error('先に Given で図を用意してください')
  return state
}

function pdfOf(svg: string): string {
  return svg.replace(/\.svg$/, '.pdf')
}

function svgPath(world: AssertWorld): string {
  return inWork(world, outputOf(world))
}

function pdfPath(world: AssertWorld): string {
  return inWork(world, pdfOf(outputOf(world)))
}

function diagramXml(labels: readonly string[]): string {
  const cells = labels.map((label, index) => (
    `<mxCell id="label-${String(index)}" value="${label}" style="rounded=1;whiteSpace=wrap;html=1;fontFamily=${FONT_FAMILY};fillColor=#ffffff;strokeColor=#4f46e5;" vertex="1" parent="1">`
    + `<mxGeometry x="40" y="${String(40 + index * 100)}" width="240" height="80" as="geometry"/></mxCell>`
  ))
  return `<mxfile><diagram name="scenario"><mxGraphModel page="0" grid="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join('')}</root></mxGraphModel></diagram></mxfile>\n`
}

// SVG と PDF の作成と、Chromium の有無のテストダブル。ファイルの読み書きと削除は実物を使う
export function doubledDependencies(): DrawioExportToolDependencies {
  return {
    chromium: {
      ...chromiumDefaultDependencies(),
      launch: () => Promise.resolve({ close: () => Promise.resolve() }),
      install: () => Promise.reject(new Error('Chromium をダウンロードしようとしました')),
    },
    export: {
      ...drawioExportDefaultDependencies(),
      exportSvg: () => Promise.resolve(DOUBLED_SVG),
      exportPdf: (_svg, outputPath) => writeFile(outputPath, '%PDF-doubled'),
    },
  }
}

function placeDiagram(world: AssertWorld, labels: readonly string[], dependencies: DrawioExportToolDependencies | undefined): void {
  mkdirSync(world.childCwd, { recursive: true })
  writeFileSync(inWork(world, DIAGRAM), diagramXml(labels))
  const state: ExportState = { labels, dependencies, elapsedMs: 0 }
  states.set(world, state)
  useDiagram(world, DIAGRAM)
  useCaller(world, async (name, given) => {
    const input = localizeInput(world, given)
    const started = performance.now()
    const result = state.dependencies === undefined
      ? await withServer(world, client => client.callTool({ name, arguments: input }, { timeout: CALL_TIMEOUT_MS }))
      : await handleDrawioExport(input, { signal: new AbortController().signal }, undefined, state.dependencies)
    state.elapsedMs = performance.now() - started
    return { ...result }
  })
}

function replaceExport(world: AssertWorld, overrides: Partial<DrawioExportToolDependencies['export']>): void {
  const state = stateOf(world)
  if (state.dependencies === undefined) throw new Error('テストダブルを使わない Scenario です')
  state.dependencies = { ...state.dependencies, export: { ...state.dependencies.export, ...overrides } }
}

Given('作業ディレクトリに、2 つの日本語のラベルがある draw.io の図がある', function (this: AssertWorld) {
  placeDiagram(this, ['実描画の確認', '日本語テキストを含む図形'], undefined)
})

Given('実行環境に、日本語の書体がインストールされている', function () {
  const fonts = spawnSync('fc-list', [`:family=${JAPANESE_FONT}`], { encoding: 'utf8' })
  const missing = [
    ...(fonts.status === 0 && fonts.stdout.trim() !== '' ? [] : [`日本語の書体 ${JAPANESE_FONT}`]),
    ...['pdftotext', 'pdffonts'].filter(command => spawnSync(command, ['-v']).error !== undefined).map(command => `poppler のコマンド ${command}`),
  ]
  if (missing.length > 0) throw new Error(`この Scenario に必要なものが実行環境にありません: ${missing.join('、')}`)
})

Given('作業ディレクトリに、draw.io の図がある', function (this: AssertWorld) {
  placeDiagram(this, ['受付'], doubledDependencies())
})

Given('作業ディレクトリに、以前に作成した PDF がある', function (this: AssertWorld) {
  writeFileSync(inWork(this, `${DIAGRAM}.pdf`), PREVIOUS_PDF)
})

const launchSlowly: Parameters<typeof exportViaEmbed>[2] = async () => {
  const browser = await launchChromium()
  const newPage = browser.newPage.bind(browser)
  browser.newPage = async (...pageArguments) => {
    const page = await newPage(...pageArguments)
    await page.route('https://embed.diagrams.net/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: DOUBLED_EMBED }))
    const setContent = page.setContent.bind(page)
    page.setContent = async (...contentArguments) => {
      await setContent(...contentArguments)
      // tsx が関数に挿入する補助の関数 __name を、ページでも定義する
      await page.evaluate('globalThis.__name = (value) => value')
      await new Promise((resolve) => {
        setTimeout(resolve, SLOW_START_MS)
      })
    }
    return page
  }
  return browser
}

// Chromium と PDF の印刷は実物を使い、embed.diagrams.net だけをテストダブルに替える
Given('実行環境の負荷が高く、draw.io の画面を開くまでに、通常より長い時間を要する', function (this: AssertWorld) {
  const defaults = drawioExportDefaultDependencies()
  stateOf(this).dependencies = {
    chromium: chromiumDefaultDependencies(),
    export: {
      ...defaults,
      exportSvg: async (xml) => {
        const svg = await exportViaEmbed(xml, { format: 'svg' }, launchSlowly)
        return svg.toString('utf8')
      },
    },
  }
})

Given('PDF の作成が失敗する', function (this: AssertWorld) {
  replaceExport(this, { exportPdf: () => Promise.reject(new Error('印刷の失敗のテストダブル')) })
})

Given('SVG の作成が失敗する', function (this: AssertWorld) {
  replaceExport(this, { exportSvg: () => Promise.reject(new Error('SVG の作成の失敗のテストダブル')) })
})

When('エージェントが、図を SVG と PDF に書き出す', async function (this: AssertWorld) {
  await writeDiagram(this, drawioExportTool.name, `${diagramOf(this)}.svg`)
})

When('エージェントが、図を SVG だけに書き出す', async function (this: AssertWorld) {
  await writeDiagram(this, drawioExportTool.name, `${diagramOf(this)}.svg`, { pdf: false })
})

When('エージェントが、出力先を指定せずに、図を書き出す', async function (this: AssertWorld) {
  await invokeTool(this, drawioExportTool.name, { input_path: diagramOf(this) })
})

// ---- 書き出したファイル ----

Then('SVG が作成される', function (this: AssertWorld) {
  assert.ok(existsSync(svgPath(this)), JSON.stringify(resultOf(this)))
  this.attach(readFileSync(svgPath(this)), { mediaType: 'image/svg+xml', fileName: path.basename(svgPath(this)) })
})

Then('PDF が作成される', function (this: AssertWorld) {
  assert.ok(existsSync(pdfPath(this)), JSON.stringify(resultOf(this)))
  this.attach(readFileSync(pdfPath(this)), { mediaType: 'application/pdf', fileName: path.basename(pdfPath(this)) })
})

Then(/^図と同じディレクトリに、(SVG|PDF) が作成される$/, function (this: AssertWorld, format: string) {
  const file = inWork(this, `${diagramOf(this)}.${format.toLowerCase()}`)
  assert.deepEqual({ failed: resultOf(this)['isError'] === true, created: existsSync(file) }, { failed: false, created: true }, JSON.stringify(resultOf(this)))
})

Then('作成した SVG と PDF のパスが返る', function (this: AssertWorld) {
  const { file, pdf } = structuredOf(this)
  assert.deepEqual({ file, pdf }, { file: svgPath(this), pdf: pdfPath(this) }, JSON.stringify(structuredOf(this)))
})

function svgSize(svg: string): readonly number[] {
  const root = /<svg\b[^>]*>/.exec(svg)?.[0] ?? ''
  return ['width', 'height'].map(name => Number(new Map(root.matchAll(/\s(width|height)="([\d.]+)px"/g).map(match => [match[1], match[2]])).get(name)))
}

// Chromium の PDF は、ページの辞書を圧縮せずに持つ
function pdfSource(world: AssertWorld): string {
  return readFileSync(pdfPath(world)).toString('latin1')
}

Then('PDF が 1 ページになる', function (this: AssertWorld) {
  assert.equal((pdfSource(this).match(/\/Type\s*\/Page\b/g) ?? []).length, 1)
})

Then('PDF の用紙の大きさが、SVG の幅と高さに一致する', function (this: AssertWorld) {
  const expected = svgSize(readFileSync(svgPath(this), 'utf8')).map(size => size * PT_PER_PX)
  const boxes = pdfSource(this).matchAll(/\/MediaBox\s*\[([^\]]*)\]/g).map(match => (match[1] ?? '').trim().split(/\s+/).map(Number)).toArray()
  const sizes = boxes.map(([left = NaN, bottom = NaN, right = NaN, top = NaN]) => [right - left, top - bottom])
  const matches = sizes.map(size => size.every((value, index) => Math.abs(value - (expected.at(index) ?? NaN)) <= MEDIA_BOX_TOLERANCE_PT))
  assert.deepEqual(matches, [true], `用紙 ${JSON.stringify(sizes)} pt、SVG ${JSON.stringify(expected)} pt`)
})

function popplerOutput(command: string, ...commandArguments: readonly string[]): string {
  const run = spawnSync(command, commandArguments, { encoding: 'utf8' })
  if (run.status !== 0) throw new Error(`${command} が失敗しました: ${run.stderr}`)
  return run.stdout
}

Then('PDF から、図の 2 つのラベルを文字として抽出できる', function (this: AssertWorld) {
  // pdftotext は折り返しの位置に改行を入れるので、空白を除いて比べる
  const text = popplerOutput('pdftotext', pdfPath(this), '-').replaceAll(/\s+/g, '')
  const { labels } = stateOf(this)
  assert.deepEqual(labels.filter(label => text.includes(label)), labels, `抽出した文字: ${text}`)
})

Then('PDF に、日本語の書体が埋め込まれる', function (this: AssertWorld) {
  const listed = popplerOutput('pdffonts', pdfPath(this))
  // 1 行目は見出し、2 行目は罫線。先頭の列が書体の名前
  const names = listed.split('\n').slice(2).map(line => line.split(/\s+/, 1)[0] ?? '')
  assert.ok(names.some(name => name.includes(JAPANESE_FONT_IN_PDF)), `Chromium が ${JAPANESE_FONT} を選びませんでした。ほかの日本語の書体がインストールされていないかを確かめてください。pdffonts の一覧:\n${listed}`)
})

Then('図の書き出しが、{int} 秒以内に完了する', function (this: AssertWorld, seconds: number) {
  const { elapsedMs } = stateOf(this)
  assert.ok(elapsedMs <= seconds * 1000, `所要時間 ${(elapsedMs / 1000).toFixed(1)} 秒、結果 ${JSON.stringify(resultOf(this))}`)
})

Then('PDF の作成は、失敗として扱われない', function (this: AssertWorld) {
  const { pdf, pdfFailed } = structuredOf(this)
  // eslint-disable-next-line unicorn/no-null -- PDF を作成しないときの結果は null
  assert.deepEqual({ pdf, pdfFailed }, { pdf: null, pdfFailed: false })
})

Then('以前に作成した PDF の内容は変わらない', function (this: AssertWorld) {
  assert.equal(readFileSync(inWork(this, `${DIAGRAM}.pdf`), 'utf8'), PREVIOUS_PDF)
})

Then('以前に作成した PDF は削除される', function (this: AssertWorld) {
  assert.equal(existsSync(inWork(this, `${DIAGRAM}.pdf`)), false)
})

Then('PDF の作成の失敗が、警告に記載される', function (this: AssertWorld) {
  const { pdf, pdfFailed, warnings } = structuredOf(this)
  const sentences: readonly unknown[] = Array.isArray(warnings) ? warnings : []
  assert.deepEqual(
    { pdf, pdfFailed, warnings: sentences.map(sentence => String(sentence).includes('PDF export failed')) },
    // eslint-disable-next-line unicorn/no-null -- PDF の作成に失敗したときの結果は null
    { pdf: null, pdfFailed: true, warnings: [true] },
    JSON.stringify(warnings),
  )
})

Then('作成された SVG では、`icon:\\/\\/` の参照がすべてアイコンの画像のデータに変換されている', function (this: AssertWorld) {
  const file = inWork(this, `${diagramOf(this)}.svg`)
  const svg = readFileSync(file, 'utf8')
  this.attach(svg, { mediaType: 'image/svg+xml', fileName: path.basename(file) })
  assert.deepEqual({ references: svg.split('icon://').length - 1, images: svg.match(/<image\s[^>]*href="data:image\/svg\+xml/g)?.length ?? 0 }, { references: 0, images: 2 })
})
