/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { SofficePdfConverter } from '../../../cli/src/infra/pptx-ooxml/soffice.js'
import { readZipEntries } from '../../../cli/tests/_helpers/zip-entries.js'
import { CALL_TIMEOUT_MS, createProjectDirectory, withServer } from './visual.js'

// v-click の無い deck の staging の単一スライドの pptx は <stepIndex>.pptx で、stepIndex は スライドの番号 * 100
const SECTION_STAGING = path.join('pptx', 'slides', 'slide-200.pptx')
const SECTION_PAGE = '---\nlayout: section\nheading: はじめに\ndescription: 背景と目的を共有します\n---\n'
const SECTION_NUMBER = 2
const RENDER_DPI = '96'
const RENDER_TIMEOUT_MS = 300_000

interface Deck {
  readonly projectDirectory: string
  pptx: string
}

interface DeckState {
  readonly animated: Deck
  readonly still: Deck
}

const states = new WeakMap<AssertWorld, DeckState>()

function stateOf(world: AssertWorld): DeckState {
  const state = states.get(world)
  if (state === undefined) throw new Error('先に、CSS アニメーションの有無だけが異なる 2 つのプロジェクトを作成する Given を実行してください')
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

// テーマの section のレイアウトから、CSS の animation の宣言を外す
function removeSectionAnimation(theme: string): void {
  const layout = path.join(theme, 'layouts', 'section.vue')
  const original = readFileSync(layout, 'utf8')
  const removed = original.split('\n').filter(line => !line.trimStart().startsWith('animation:')).join('\n')
  if (removed === original) throw new Error(`${layout} に animation の宣言がありません`)
  writeFileSync(layout, removed)
}

async function createDeck(world: AssertWorld, name: string, prepareTheme?: (theme: string) => void): Promise<Deck> {
  const projectDirectory = await createProjectDirectory(world, prepareTheme === undefined ? { name } : { name, prepareTheme })
  writeFileSync(path.join(projectDirectory, 'pages', 'section.md'), SECTION_PAGE)
  const slides = path.join(projectDirectory, 'slides.md')
  writeFileSync(slides, sectionDeck(readFileSync(slides, 'utf8')))
  return { projectDirectory, pptx: '' }
}

const animatedDecks = new WeakMap<AssertWorld, Deck>()

Given('Slidev のプロジェクトの章の見出しのスライドに、CSS アニメーションがある', async function (this: AssertWorld) {
  animatedDecks.set(this, await createDeck(this, 'animated'))
})

Given('CSS アニメーションだけが無い、同じ内容の Slidev のプロジェクトがある', async function (this: AssertWorld) {
  const animated = animatedDecks.get(this)
  if (animated === undefined) throw new Error('先に、CSS アニメーションのある Slidev のプロジェクトを作成してください')
  states.set(this, { animated, still: await createDeck(this, 'still', removeSectionAnimation) })
})

When('エージェントが、2 つのプロジェクトのスライドを PPTX に変換する', async function (this: AssertWorld) {
  const { animated, still } = stateOf(this)
  for (const deck of [animated, still]) {
    const output = `${deck.projectDirectory}.pptx`
    const result = await withServer(this, async client => await client.callTool({ name: 'slide_convert', arguments: { project_dir: deck.projectDirectory, out_path: output, cache: false } }, { timeout: CALL_TIMEOUT_MS * 3 }))
    this.attach(JSON.stringify(result, undefined, 2), { mediaType: 'application/json', fileName: `${path.basename(deck.projectDirectory)} の slide_convert の結果` })
    if (result.isError === true) throw new Error(`slide_convert が失敗しました: ${JSON.stringify(result.content)}`)
    deck.pptx = output
  }
})

// LibreOffice で pptx を PDF にし、page を pdftoppm で画像にする。比べる PPM と、添付する PNG のパスを返す
async function render(world: AssertWorld, pptx: string, page: number, name: string): Promise<{ readonly ppm: string, readonly png: string }> {
  const directory = path.join(world.runDirectory, 'render', name)
  mkdirSync(directory, { recursive: true })
  const { pdfPath } = await new SofficePdfConverter().convertToPdf({ inputPath: pptx, outputDirectory: directory, timeoutMs: RENDER_TIMEOUT_MS })
  if (!existsSync(pdfPath)) throw new Error(`${pptx} を PDF にできませんでした`)
  const prefix = path.join(directory, 'page')
  // pdftoppm の既定の形式は PPM で、-png を付けると PNG になる
  for (const format of [[], ['-png']]) {
    const image = spawnSync('pdftoppm', ['-r', RENDER_DPI, '-f', String(page), '-l', String(page), '-singlefile', ...format, pdfPath, prefix], { encoding: 'utf8', timeout: RENDER_TIMEOUT_MS })
    if (image.status !== 0) throw new Error(`${pdfPath} の ${String(page)} ページを画像にできませんでした: ${image.stderr}`)
  }
  const files = readdirSync(directory)
  if (!files.includes('page.ppm') || !files.includes('page.png')) throw new Error(`${directory} に画像がありません: ${files.join(', ')}`)
  return { ppm: path.join(directory, 'page.ppm'), png: path.join(directory, 'page.png') }
}

async function hasTiming(pptx: string, part: string): Promise<boolean> {
  const entries = await readZipEntries(pptx)
  const xml = entries.get(part)
  if (xml === undefined) throw new Error(`${pptx} に ${part} がありません`)
  return xml.toString('utf8').includes('<p:timing')
}

Then('章の見出しのスライドの見た目が、2 つの PPTX で一致する', async function (this: AssertWorld) {
  const { animated, still } = stateOf(this)
  if (animated.pptx === '' || still.pptx === '') throw new Error('変換が終わっていません')
  // 除去の前の単一スライドの pptx で、アニメーションの有無が 2 つの deck で分かれていることを確かめる
  const sectionPart = 'ppt/slides/slide1.xml'
  if (!await hasTiming(path.join(animated.projectDirectory, SECTION_STAGING), sectionPart)) throw new Error('アニメーションを持つ deck の section スライドに、除去の前の p:timing がありません')
  if (await hasTiming(path.join(still.projectDirectory, SECTION_STAGING), sectionPart)) throw new Error('アニメーションを外した deck の section スライドに p:timing があります')
  if (await hasTiming(animated.pptx, `ppt/slides/slide${String(SECTION_NUMBER)}.xml`)) throw new Error('変換後の section スライドに p:timing が残っています')
  const removed = await render(this, animated.pptx, SECTION_NUMBER, 'animated')
  const without = await render(this, still.pptx, SECTION_NUMBER, 'still')
  const cover = await render(this, animated.pptx, 1, 'cover')
  this.attach(readFileSync(removed.png), { mediaType: 'image/png', fileName: 'アニメーションを除去した section スライド' })
  this.attach(readFileSync(without.png), { mediaType: 'image/png', fileName: 'アニメーションを持たない section スライド' })
  // 陰性対照: 別のスライドの画像とは一致しないので、比べ方が違いを拾える
  if (readFileSync(cover.ppm).equals(readFileSync(removed.ppm))) throw new Error('cover と section の画像が一致しました。描画が空の可能性があります')
  if (!readFileSync(removed.ppm).equals(readFileSync(without.ppm))) throw new Error('アニメーションを除去した section スライドと、アニメーションを持たない section スライドの画像が、画素で一致しません')
})
