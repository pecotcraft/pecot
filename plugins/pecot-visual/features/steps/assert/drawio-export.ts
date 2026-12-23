/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { drawioExportDefaultDependencies } from '../../../cli/src/commands/drawio/export.js'
import { exportViaEmbed } from '../../../cli/src/infra/drawio/screenshot.js'
import { launchChromium } from '../../../cli/src/infra/playwright/launch.js'
import { chromiumDefaultDependencies } from '../../../cli/src/mcp/tools/_shared.js'
import { handleDrawioExport } from '../../../cli/src/mcp/tools/drawio.js'
import type { DrawioExportToolDependencies } from '../../../cli/src/mcp/tools/drawio.js'
import { CALL_TIMEOUT_MS, withServer } from './visual.js'

const WORK_DIRECTORY = '<作業ディレクトリ>'
const DIAGRAM = 'diagram.drawio'
const SVG_FILE = 'diagram.drawio.svg'
const PDF_FILE = 'diagram.drawio.pdf'
const UPPERCASE_SVG_FILE = 'diagram.SVG'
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
  result: Readonly<Record<string, unknown>> | undefined
  elapsedMs: number
}

const states = new WeakMap<AssertWorld, ExportState>()

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stateOf(world: AssertWorld): ExportState {
  const state = states.get(world)
  if (state === undefined) throw new Error('先に Given で図を用意してください')
  return state
}

function resultOf(world: AssertWorld): Readonly<Record<string, unknown>> {
  const { result } = stateOf(world)
  if (result === undefined) throw new Error('先に When で drawio_export を実行してください')
  return result
}

function structuredOf(world: AssertWorld): Readonly<Record<string, unknown>> {
  const structured = resultOf(world)['structuredContent']
  if (!isRecord(structured)) throw new Error('structuredContent がありません')
  return structured
}

function inWork(world: AssertWorld, name: string): string {
  return path.join(world.childCwd, name)
}

// 作業ディレクトリのファイルのうち、指定した名前があるかどうか
function presence(world: AssertWorld, ...names: readonly string[]): Readonly<Record<string, boolean>> {
  return Object.fromEntries(names.map(name => [name, existsSync(inWork(world, name))]))
}

function assertOnlyDiagram(world: AssertWorld): void {
  assert.deepEqual(readdirSync(world.childCwd), [DIAGRAM])
}

function diagramXml(labels: readonly string[]): string {
  const cells = labels.map((label, index) => (
    `<mxCell id="label-${String(index)}" value="${label}" style="rounded=1;whiteSpace=wrap;html=1;fontFamily=${FONT_FAMILY};fillColor=#ffffff;strokeColor=#4f46e5;" vertex="1" parent="1">`
    + `<mxGeometry x="40" y="${String(40 + index * 100)}" width="240" height="80" as="geometry"/></mxCell>`
  ))
  return `<mxfile><diagram name="scenario"><mxGraphModel page="0" grid="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join('')}</root></mxGraphModel></diagram></mxfile>\n`
}

// SVG と PDF の作成と、Chromium の有無のテストダブル。ファイルの読み書きと削除は実物を使う
function doubledDependencies(): DrawioExportToolDependencies {
  return {
    chromium: {
      isInstalled: () => Promise.resolve(true),
      isAutoInstallEnabled: () => false,
      browsersRoot: () => '/doubled/ms-playwright',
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
  states.set(world, { labels, dependencies, result: undefined, elapsedMs: 0 })
}

// Chromium の有無を決める step は、図を用意する step より先に実行されることがある
const pendingChromium = new WeakMap<AssertWorld, DrawioExportToolDependencies['chromium']>()

function placeDoubledDiagram(world: AssertWorld): void {
  const dependencies = doubledDependencies()
  const chromium = pendingChromium.get(world) ?? dependencies.chromium
  placeDiagram(world, ['受付'], { ...dependencies, chromium })
}

function replaceExport(world: AssertWorld, overrides: Partial<DrawioExportToolDependencies['export']>): void {
  const state = stateOf(world)
  if (state.dependencies === undefined) throw new Error('テストダブルを使わない Scenario です')
  state.dependencies = { ...state.dependencies, export: { ...state.dependencies.export, ...overrides } }
}

Given('作業ディレクトリに、`実描画の確認` と `日本語テキストを含む図形` をラベルとする図 `diagram.drawio` がある', function (this: AssertWorld) {
  placeDiagram(this, ['実描画の確認', '日本語テキストを含む図形'], undefined)
})

Given('実行環境に、日本語の書体 Noto Sans CJK JP がインストールされている', function () {
  const fonts = spawnSync('fc-list', [`:family=${JAPANESE_FONT}`], { encoding: 'utf8' })
  const missing = [
    ...(fonts.status === 0 && fonts.stdout.trim() !== '' ? [] : [`日本語の書体 ${JAPANESE_FONT}`]),
    ...['pdftotext', 'pdffonts'].filter(command => spawnSync(command, ['-v']).error !== undefined).map(command => `poppler のコマンド ${command}`),
  ]
  if (missing.length > 0) throw new Error(`この Scenario に必要なものが実行環境にありません: ${missing.join('、')}`)
  // ほかの日本語の書体が優先される環境では、Chromium が Noto Sans CJK JP を選ばない
  const preferred = spawnSync('fc-match', ['-f', '%{family}', 'sans-serif:lang=ja'], { encoding: 'utf8' }).stdout
  if (!preferred.includes(JAPANESE_FONT)) throw new Error(`fontconfig が日本語の書体に ${JAPANESE_FONT} を選びません: ${preferred}`)
})

Given('作業ディレクトリに、図 `diagram.drawio` がある', function (this: AssertWorld) {
  placeDoubledDiagram(this)
})

Given('作業ディレクトリに、図 `diagram.drawio` と、以前に作成した `diagram.drawio.pdf` がある', function (this: AssertWorld) {
  placeDoubledDiagram(this)
  writeFileSync(inWork(this, PDF_FILE), PREVIOUS_PDF)
})

// Chromium と PDF の印刷は実物を使い、embed.diagrams.net だけをテストダブルに替える
Given('実行環境の負荷が高く、`drawio_export` が draw.io の画面を開くまでの時間が、通常より 4 秒長い', function (this: AssertWorld) {
  const defaults = drawioExportDefaultDependencies()
  const launchSlowly: typeof launchChromium = async () => {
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

Given('PDF の印刷が失敗する', function (this: AssertWorld) {
  replaceExport(this, { exportPdf: () => Promise.reject(new Error('印刷の失敗のテストダブル')) })
})

Given('draw.io での SVG の作成が失敗する', function (this: AssertWorld) {
  replaceExport(this, { exportSvg: () => Promise.reject(new Error('SVG の作成の失敗のテストダブル')) })
})

Given('Chromium がインストールされておらず、Chromium の自動のダウンロードを有効にしていない', function (this: AssertWorld) {
  pendingChromium.set(this, { ...doubledDependencies().chromium, isInstalled: () => Promise.resolve(false) })
})

// doc string の <作業ディレクトリ> を実行のディレクトリに置き換えて、drawio_export を呼ぶ
When('利用者のエージェントが次の入力で `drawio_export` を実行する', async function (this: AssertWorld, block: string) {
  const state = stateOf(this)
  const input: unknown = JSON.parse(block.replaceAll(WORK_DIRECTORY, () => this.childCwd))
  if (!isRecord(input)) throw new TypeError(`入力が JSON のオブジェクトではありません: ${block}`)
  const { dependencies } = state
  const started = performance.now()
  state.result = dependencies === undefined
    ? await withServer(this, client => client.callTool({ name: 'drawio_export', arguments: input }, { timeout: CALL_TIMEOUT_MS }))
    : await handleDrawioExport(input, { signal: new AbortController().signal }, dependencies)
  state.elapsedMs = performance.now() - started
  this.attach(JSON.stringify(state.result, undefined, 2), { mediaType: 'application/json', fileName: 'drawio_export の結果' })
})

Then('結果の `file` が `diagram.drawio.svg` のパス、`pdf` が `diagram.drawio.pdf` のパスになり、2 つのファイルが作成される', function (this: AssertWorld) {
  const structured = structuredOf(this)
  assert.deepEqual(
    { file: structured['file'], pdf: structured['pdf'], ...presence(this, SVG_FILE, PDF_FILE) },
    { file: inWork(this, SVG_FILE), pdf: inWork(this, PDF_FILE), [SVG_FILE]: true, [PDF_FILE]: true },
    JSON.stringify(structured),
  )
  this.attach(readFileSync(inWork(this, SVG_FILE)), { mediaType: 'image/svg+xml', fileName: SVG_FILE })
  this.attach(readFileSync(inWork(this, PDF_FILE)), { mediaType: 'application/pdf', fileName: PDF_FILE })
})

function svgSize(svg: string): readonly number[] {
  const root = /<svg\b[^>]*>/.exec(svg)?.[0] ?? ''
  return ['width', 'height'].map(name => Number(new Map(root.matchAll(/\s(width|height)="([\d.]+)px"/g).map(match => [match[1], match[2]])).get(name)))
}

Then('PDF は 1 ページで、用紙の大きさが SVG の幅と高さに一致する', function (this: AssertWorld) {
  const pdf = readFileSync(inWork(this, PDF_FILE)).toString('latin1')
  const expected = svgSize(readFileSync(inWork(this, SVG_FILE), 'utf8')).map(size => size * PT_PER_PX)
  // Chromium の PDF は、ページの辞書を圧縮せずに持つ
  const boxes = pdf.matchAll(/\/MediaBox\s*\[([^\]]*)\]/g).map(match => (match[1] ?? '').trim().split(/\s+/).map(Number)).toArray()
  const sizes = boxes.map(([left = NaN, bottom = NaN, right = NaN, top = NaN]) => [right - left, top - bottom])
  const matches = sizes.map(size => size.every((value, index) => Math.abs(value - (expected.at(index) ?? NaN)) <= MEDIA_BOX_TOLERANCE_PT))
  assert.deepEqual(
    { pages: (pdf.match(/\/Type\s*\/Page\b/g) ?? []).length, matches },
    { pages: 1, matches: [true] },
    `用紙 ${JSON.stringify(sizes)} pt、SVG ${JSON.stringify(expected)} pt`,
  )
})

function popplerOutput(command: string, ...commandArguments: readonly string[]): string {
  const run = spawnSync(command, commandArguments, { encoding: 'utf8' })
  if (run.status !== 0) throw new Error(`${command} が失敗しました: ${run.stderr}`)
  return run.stdout
}

Then('PDF から、図の 2 つのラベルを文字として抽出できる', function (this: AssertWorld) {
  // pdftotext は折り返しの位置に改行を入れるので、空白を除いて比べる
  const text = popplerOutput('pdftotext', inWork(this, PDF_FILE), '-').replaceAll(/\s+/g, '')
  const { labels } = stateOf(this)
  assert.deepEqual(labels.filter(label => text.includes(label)), labels, `抽出した文字: ${text}`)
})

Then('PDF に Noto Sans CJK JP が埋め込まれる', function (this: AssertWorld) {
  const listed = popplerOutput('pdffonts', inWork(this, PDF_FILE))
  // 1 行目は見出し、2 行目は罫線。先頭の列が書体の名前
  const names = listed.split('\n').slice(2).map(line => line.split(/\s+/, 1)[0] ?? '')
  assert.ok(names.some(name => name.includes(JAPANESE_FONT_IN_PDF)), `pdffonts の一覧:\n${listed}`)
})

Then('入力ファイルと同じディレクトリに、`diagram.drawio.svg` と `diagram.drawio.pdf` が作成される', function (this: AssertWorld) {
  assert.deepEqual(presence(this, SVG_FILE, PDF_FILE), { [SVG_FILE]: true, [PDF_FILE]: true })
})

Then('{int} 秒以内に、`diagram.drawio.svg` と `diagram.drawio.pdf` が作成される', function (this: AssertWorld, seconds: number) {
  const { elapsedMs } = stateOf(this)
  assert.deepEqual(
    { inTime: elapsedMs <= seconds * 1000, ...presence(this, SVG_FILE, PDF_FILE) },
    { inTime: true, [SVG_FILE]: true, [PDF_FILE]: true },
    `所要時間 ${(elapsedMs / 1000).toFixed(1)} 秒、結果 ${JSON.stringify(resultOf(this))}`,
  )
})

Then('`diagram.drawio.svg` が作成され、結果の `pdf` が `null`、`pdfFailed` が `false` になる', function (this: AssertWorld) {
  const { pdf, pdfFailed } = structuredOf(this)
  // eslint-disable-next-line unicorn/no-null -- PDF を作成しないときの結果は null
  assert.deepEqual({ pdf, pdfFailed, ...presence(this, SVG_FILE) }, { pdf: null, pdfFailed: false, [SVG_FILE]: true })
})

Then('`diagram.drawio.pdf` の内容は変わらない', function (this: AssertWorld) {
  assert.equal(readFileSync(inWork(this, PDF_FILE), 'utf8'), PREVIOUS_PDF)
})

Then('結果の `isError` が `true` にならず、`pdf` が `null`、`pdfFailed` が `true` になる', function (this: AssertWorld) {
  const { pdf, pdfFailed } = structuredOf(this)
  // eslint-disable-next-line unicorn/no-null -- PDF の作成に失敗したときの結果は null
  assert.deepEqual({ failed: resultOf(this)['isError'] === true, pdf, pdfFailed }, { failed: false, pdf: null, pdfFailed: true })
})

Then('結果の `warnings` に、PDF の作成の失敗を知らせる文が 1 件ある', function (this: AssertWorld) {
  const { warnings } = structuredOf(this)
  const sentences: readonly unknown[] = Array.isArray(warnings) ? warnings : []
  assert.deepEqual(sentences.map(sentence => String(sentence).includes('PDF export failed')), [true], JSON.stringify(warnings))
})

Then('`diagram.drawio.svg` が作成され、以前の `diagram.drawio.pdf` は削除される', function (this: AssertWorld) {
  assert.deepEqual(presence(this, SVG_FILE, PDF_FILE), { [SVG_FILE]: true, [PDF_FILE]: false })
})

Then(/^結果の `isError` が `true`、`kind` が `([^`]+)` になる$/, function (this: AssertWorld, kind: string) {
  assert.deepEqual({ isError: resultOf(this)['isError'], kind: structuredOf(this)['kind'] }, { isError: true, kind })
})

Then('結果の `detail` に、`runtime_setup` の実行の案内がある', function (this: AssertWorld) {
  assert.match(String(structuredOf(this)['detail']), /call the `runtime_setup` tool/)
})

Then('作業ディレクトリに、SVG と PDF のどちらも作成されない', function (this: AssertWorld) {
  assertOnlyDiagram(this)
})

Then('作業ディレクトリに、`diagram.png` と PDF のどちらも作成されない', function (this: AssertWorld) {
  assertOnlyDiagram(this)
})

Then('結果の `isError` が `true` にならず、`diagram.SVG` が作成される', function (this: AssertWorld) {
  assert.deepEqual({ failed: resultOf(this)['isError'] === true, ...presence(this, UPPERCASE_SVG_FILE) }, { failed: false, [UPPERCASE_SVG_FILE]: true })
})
