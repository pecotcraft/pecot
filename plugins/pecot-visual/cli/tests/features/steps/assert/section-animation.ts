/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { SofficePdfConverter } from '../../../../src/infra/pptx-ooxml/soffice.js'
import { CALL_TIMEOUT_MS, createTalkDirectory, withServer } from './visual.js'

// v-click の無い deck の staging の単一スライドの pptx は <stepIndex>.pptx で、stepIndex は スライドの番号 * 100
const SECTION_STAGING = path.join('pptx', 'slides', 'slide-200.pptx')
const SECTION_PAGE = '---\nlayout: section\nheading: はじめに\ndescription: 背景と目的を共有します\n---\n'
const RENDER_DPI = '96'
const RENDER_TIMEOUT_MS = 300_000

interface DeckState {
  readonly talkDirectory: string
  pptx: string
}

const states = new WeakMap<AssertWorld, DeckState>()

function stateOf(world: AssertWorld): DeckState {
  const state = states.get(world)
  if (state === undefined) throw new Error('先に「アニメーションを持つ section スライドを含む deck がある」を置いてください')
  return state
}

// slide_create の slides.md を、headmatter を残して cover・section・end の 3 枚にする
function sectionDeck(original: string): string {
  const lines = original.split('\n')
  const closing = lines.indexOf('---', 1)
  if (closing === -1 || lines[0] !== '---') throw new Error(`slides.md の headmatter が読めません:\n${original.slice(0, 200)}`)
  const headmatter = lines.slice(0, closing + 1).map(line => (line.startsWith('src:') ? 'src: ./pages/cover.md' : line))
  return [...headmatter, '', '---', 'src: ./pages/section.md', '---', '', '---', 'src: ./pages/end.md', '---', ''].join('\n')
}

Given('アニメーションを持つ section スライドを含む deck がある', async function (this: AssertWorld) {
  const talkDirectory = await createTalkDirectory(this)
  writeFileSync(path.join(talkDirectory, 'pages', 'section.md'), SECTION_PAGE)
  const slides = path.join(talkDirectory, 'slides.md')
  writeFileSync(slides, sectionDeck(readFileSync(slides, 'utf8')))
  states.set(this, { talkDirectory, pptx: '' })
})

// doc string の引数の <deck> を、Given が作った talk-dir のパスに置き換えて slide_convert を呼ぶ
When('利用者が次の引数で slide_convert を呼び、deck を pptx に変換する', async function (this: AssertWorld, block: string) {
  const state = stateOf(this)
  const parsed: unknown = JSON.parse(block.replaceAll('<deck>', () => state.talkDirectory))
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new TypeError(`引数が JSON のオブジェクトではありません: ${block}`)
  const parameters = new Map<string, unknown>(Object.entries(parsed))
  const outPath = parameters.get('out_path')
  if (typeof outPath !== 'string') throw new TypeError(`out_path がありません: ${block}`)
  const result = await withServer(this, async client => await client.callTool({ name: 'slide_convert', arguments: Object.fromEntries(parameters) }, { timeout: CALL_TIMEOUT_MS * 3 }))
  this.attach(JSON.stringify(result, undefined, 2), { mediaType: 'application/json', fileName: 'slide_convert の結果' })
  if (result.isError === true) throw new Error(`slide_convert が失敗しました: ${JSON.stringify(result.content)}`)
  state.pptx = outPath
})

// LibreOffice で pptx を PDF にし、page を pdftoppm で画像にする。比べる PPM と、添付する PNG のパスを返す
async function render(world: AssertWorld, pptx: string, page: number, name: string): Promise<{ readonly ppm: string, readonly png: string }> {
  const directory = path.join(world.runDirectory, 'render', name)
  mkdirSync(directory, { recursive: true })
  const { pdfPath } = await new SofficePdfConverter().convertToPdf({ inputPath: pptx, outputDirectory: directory, timeoutMs: RENDER_TIMEOUT_MS })
  if (!existsSync(pdfPath)) throw new Error(`${pptx} を PDF にできませんでした`)
  const prefix = path.join(directory, 'page')
  for (const format of ['-ppm', '-png']) {
    const image = spawnSync('pdftoppm', ['-r', RENDER_DPI, '-f', String(page), '-l', String(page), '-singlefile', format, pdfPath, prefix], { encoding: 'utf8', timeout: RENDER_TIMEOUT_MS })
    if (image.status !== 0) throw new Error(`${pdfPath} の ${String(page)} ページを画像にできませんでした: ${image.stderr}`)
  }
  const files = readdirSync(directory)
  if (!files.includes('page.ppm') || !files.includes('page.png')) throw new Error(`${directory} に画像がありません: ${files.join(', ')}`)
  return { ppm: path.join(directory, 'page.ppm'), png: path.join(directory, 'page.png') }
}

Then('除去の前の単一スライドの pptx と、変換後の section スライドを描画した PNG が、画素で一致する', async function (this: AssertWorld) {
  const state = stateOf(this)
  if (state.pptx === '') throw new Error('変換が終わっていません')
  const staging = path.join(state.talkDirectory, SECTION_STAGING)
  if (!existsSync(staging)) throw new Error(`除去の前の section スライドの pptx がありません: ${staging}`)
  const before = await render(this, staging, 1, 'before')
  const after = await render(this, state.pptx, 2, 'after')
  const cover = await render(this, state.pptx, 1, 'cover')
  this.attach(readFileSync(before.png), { mediaType: 'image/png', fileName: '除去の前の section スライド' })
  this.attach(readFileSync(after.png), { mediaType: 'image/png', fileName: '変換後の section スライド' })
  // 陰性対照: 別のスライドの画像とは一致しないので、比べ方が違いを拾える
  if (readFileSync(cover.ppm).equals(readFileSync(after.ppm))) throw new Error('cover と section の画像が一致しました。描画が空の可能性があります')
  if (!readFileSync(before.ppm).equals(readFileSync(after.ppm))) throw new Error('除去の前と変換後の section スライドの画像が、画素で一致しません')
})
