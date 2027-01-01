/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

import { Given, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../tools/scenario-runs/src/cucumber/assert/world.js'
import { ensureProjectThemeLinked, linkedThemeDefaultDependencies } from '../../../cli/src/commands/slidev-project/linked-theme.js'
import { slideConvertDefaultDependencies } from '../../../cli/src/commands/slidev-to-pptx/convert.js'
import { pluginDependencyRoot } from '../../../cli/src/infra/_shared/dependency-root.js'
import { syncGeneratedFiles } from '../../../cli/src/infra/slidev-project/fs.js'
import type { ToolDefinition } from '../../../cli/src/mcp/server.js'
import { slideConvertTool } from '../../../cli/src/mcp/tools/slide-convert.js'
import { createCachePipeline, spawnSuccess } from '../../../cli/tests/_helpers/conversion-doubles.js'
import { buildPng, encodeTruecolorPng } from '../../../cli/tests/_helpers/image-fixture.js'
import { connectInProcess, inWork, localizeInput } from './in-process-server.js'
import { recordProjectFiles } from './project-files.js'
import { chromiumDoubles, createSoftware, recordSoftware, runtimeDoubles, startBrowser, type Software } from './required-software.js'
import { specifyTarget } from './slide-operation.js'
import { callTool, invokeToolWithProgress, isRecord, useCaller, type ToolCallResult } from './tool-call.js'
import { CALL_TIMEOUT_MS, copyTheme, createProjectDirectory, isBuiltServerUsed, PLUGIN_ROOT, withServer } from './visual.js'

const PROJECT = '/work/talk'
const RED: readonly [number, number, number] = [220, 20, 20]
const BLUE: readonly [number, number, number] = [20, 20, 220]
export const REPLACED_IMAGE = buildPng(400, 200, BLUE)
export const DIAGRAM_FILE = `${PROJECT}/public/flow.svg`
const HEADINGS: readonly [string, string, string] = ['売上の概要', '売上の内訳', '今後の予定']
const TITLE = '売上の報告'
export const CHANGED_BODY = '来月の予定を追加した。'
const CLICK_BODY = '<div v-click>クリックで表示する項目</div>'

interface Slide {
  readonly layout: string
  readonly heading: string
  readonly frontmatter?: readonly string[]
  readonly body?: string
}

interface Project {
  readonly directory: string
  /**
  1 枚目のスライドの項目を除いた、slides.md の headmatter
  */
  readonly settings: readonly string[]
  readonly slides: readonly Slide[]
}

const projects = new WeakMap<AssertWorld, Project>()

function projectOf(world: AssertWorld): Project {
  const project = projects.get(world)
  if (project === undefined) throw new Error('先に Slidev のプロジェクトを作成する Given を実行してください')
  return project
}

// section のレイアウトは画像を含むので、PPTX の画像も比べられる
function threeSlides(): readonly [Slide, Slide, Slide] {
  return [
    { layout: 'section', heading: HEADINGS[0] },
    { layout: 'plain', heading: HEADINGS[1] },
    { layout: 'section', heading: HEADINGS[2] },
  ]
}

function writeProject(world: AssertWorld, project: Project): void {
  projects.set(world, project)
  const blocks = project.slides.map((slide, index) => [
    '---',
    ...(index === 0 ? project.settings : []),
    `layout: ${slide.layout}`,
    `heading: ${slide.heading}`,
    ...(slide.frontmatter ?? []),
    '---',
    '',
    slide.body ?? '',
    '',
  ].join('\n'))
  writeFileSync(path.join(project.directory, 'slides.md'), blocks.join('\n'))
}

function changeSlide(world: AssertWorld, slideNumber: number, change: (slide: Slide) => Slide): void {
  const project = projectOf(world)
  assert.ok(slideNumber <= project.slides.length, `${String(slideNumber)} 枚目のスライドがありません`)
  writeProject(world, { ...project, slides: project.slides.map((slide, index) => (index + 1 === slideNumber ? change(slide) : slide)) })
}

function addSlide(world: AssertWorld, slide: Slide): void {
  const project = projectOf(world)
  writeProject(world, { ...project, slides: [...project.slides, slide] })
}

function useConversionServer(world: AssertWorld): void {
  useCaller(world, async (name, input) => {
    recordProjectFiles(world)
    return await withServer(
      world,
      async client => await client.callTool({ name, arguments: localizeInput(world, input) }, { timeout: CALL_TIMEOUT_MS * 3 }),
    )
  })
}

// slide_create で Slidev のプロジェクトを作成し、build した MCP サーバで変換できるようにする
async function createProject(world: AssertWorld, slides: readonly Slide[], themeName?: string): Promise<void> {
  const directory = await createProjectDirectory(world, { name: 'talk', ...(themeName !== undefined && { themeName }) })
  const lines = readFileSync(path.join(directory, 'slides.md'), 'utf8').split('\n')
  const settings = lines.slice(1, lines.indexOf('---', 1)).filter(line => !line.startsWith('src:'))
  writeProject(world, { directory, settings, slides })
  useConversionServer(world)
}

// slidev build と描画をテストダブルにした slide_convert。必要なソフトウェアが無いと、どちらも失敗する
function convertToolWithDoubles(world: AssertWorld, slideCount: number, software: Software): ToolDefinition {
  const bundlePath = path.join(world.runDirectory, 'dom-to-pptx.bundle.js')
  writeFileSync(bundlePath, '')
  const pipeline = createCachePipeline({ bundlePath }, slideCount)
  return slideConvertTool(
    () => ({
      ...slideConvertDefaultDependencies(),
      slidevRunner: { build: () => software.runtime ? Promise.resolve(spawnSuccess()) : Promise.reject(new Error('Cannot find package @slidev/cli')) },
      pptxConverter: {
        convert: async (config) => {
          await startBrowser(software)
          return await pipeline.convert(config)
        },
      },
      ensureThemeLinked: async (directory, context) => await ensureProjectThemeLinked(
        directory,
        { ...linkedThemeDefaultDependencies(pluginDependencyRoot(), context), storeRoot: () => path.join(world.runDirectory, 'themes') },
      ),
    }),
    () => runtimeDoubles(software),
    () => chromiumDoubles(software),
  )
}

function useDoubles(world: AssertWorld, software: Software = createSoftware({ browsers: new Set(['chromium-headless-shell']) })): void {
  mkdirSync(world.childCwd, { recursive: true })
  recordSoftware(world, software)
  const tool = convertToolWithDoubles(world, HEADINGS.length, software)
  useCaller(world, async (name, input, onProgress) => {
    recordProjectFiles(world)
    const client = await connectInProcess(world, [tool])
    return await client.callTool({ name, arguments: localizeInput(world, input) }, { timeout: CALL_TIMEOUT_MS, ...(onProgress !== undefined && { onprogress: onProgress }) })
  })
}

// slide_create を使用せずに、テーマを参照する 3 枚の Slidev のプロジェクトを作成する
async function placeProject(world: AssertWorld, title = TITLE, software?: Software): Promise<void> {
  const theme = copyTheme(world, 'talk-theme')
  const manifest: unknown = JSON.parse(readFileSync(path.join(theme, 'package.json'), 'utf8'))
  const themeName = isRecord(manifest) ? String(manifest['name']) : ''
  const directory = inWork(world, PROJECT)
  mkdirSync(directory, { recursive: true })
  writeFileSync(path.join(directory, 'package.json'), JSON.stringify({ name: 'talk', private: true, dependencies: { [themeName]: `file:${theme}` } }))
  await syncGeneratedFiles(directory, { themeName })
  writeProject(world, { directory, settings: [`theme: ${themeName}`, `title: ${title}`], slides: threeSlides() })
  useDoubles(world, software)
}

async function placeThreeSlides(world: AssertWorld): Promise<void> {
  if (isBuiltServerUsed(world)) await createProject(world, threeSlides())
  else await placeProject(world)
}

const firstResults = new WeakMap<AssertWorld, ToolCallResult>()

async function convertOnce(world: AssertWorld): Promise<void> {
  const result = await callTool(world, 'slide_convert', { project_dir: PROJECT, out_path: '/work/first.pptx' })
  world.attach(JSON.stringify(result, undefined, 2), { mediaType: 'application/json', fileName: '1 回目の slide_convert の結果' })
  assert.notEqual(result['isError'], true)
  firstResults.set(world, result)
}

// 発表者ノートは、スライドの本文の末尾のコメントに記載する
function withNote(slide: Slide, lines: readonly string[]): Slide {
  return { ...slide, body: [slide.body ?? '', '<!--', ...lines, '-->'].join('\n') }
}

function writeIndexHtml(project: Project, [red, green, blue]: readonly [number, number, number]): void {
  writeFileSync(path.join(project.directory, 'index.html'), `<head>\n<style>\nh1 { color: rgb(${String(red)}, ${String(green)}, ${String(blue)}) !important; }\n</style>\n</head>\n`)
}

// 表示しない .point-number は、画像への変換で大きさを取得できずに失敗する
const HIDDEN_ELEMENT = '<div class="point-number" style="display: none">2</div>'
// 存在しないファイルの import は、slidev build が失敗する
const BROKEN_BODY = '<script setup>\nimport \'./missing.js\'\n</script>'

// ---- スライドの内容 ----

Given('Slidev のプロジェクトに、3 枚のスライドがある', async function (this: AssertWorld) {
  await placeThreeSlides(this)
})

Given('Slidev のプロジェクトに、2 枚のスライドがある', async function (this: AssertWorld) {
  await createProject(this, threeSlides().slice(0, 2))
})

Given(/^Slidev のプロジェクトに、見出しが「([^」]+)」のスライドと「([^」]+)」のスライドが、この順にある$/, async function (this: AssertWorld, first: string, second: string) {
  await createProject(this, [{ layout: 'plain', heading: first }, { layout: 'plain', heading: second }])
})

Given('Slidev のプロジェクトに、クリックを 1 回すると項目を表示するスライドがある', async function (this: AssertWorld) {
  const [first, second] = threeSlides()
  await createProject(this, [{ ...second, body: CLICK_BODY }, first])
})

Given('2 枚目のスライドが、クリックを 1 回すると項目を表示する', function (this: AssertWorld) {
  changeSlide(this, 2, slide => ({ ...slide, body: CLICK_BODY }))
})

Given(/^スライドの文字「([^」]+)」に、(https:\S+) へのリンクがある$/, async function (this: AssertWorld, text: string, url: string) {
  await createProject(this, [{ layout: 'link', heading: '関連リソース', frontmatter: ['cards:', `  - title: ${text}`, `    url: ${url}`] }])
})

Given('slides.md に、routerMode: hash が指定されている', function (this: AssertWorld) {
  const project = projectOf(this)
  writeProject(this, { ...project, settings: [...project.settings, 'routerMode: hash'] })
})

Given(/^slides\.md のタイトルが、「([^」]+)」になっている$/, async function (this: AssertWorld, title: string) {
  await placeProject(this, title)
})

// テーマの cover の見出しだけが、本文と異なるフォントを使用する
Given('1 枚目のスライドが、本文のフォントだけを使用している', async function (this: AssertWorld) {
  await createProject(this, [{ layout: 'end', heading: 'Summary' }])
})

Given('2 枚目のスライドが、見出しのフォントも使用している', function (this: AssertWorld) {
  addSlide(this, { layout: 'cover', heading: 'Report', frontmatter: ['subtitle: Sales'] })
})

Given('1 枚目のスライドが、スライドの総数を表示している', function (this: AssertWorld) {
  changeSlide(this, 1, slide => ({ ...slide, body: '総数は{{ $slidev.nav.total }}枚' }))
})

Given(/^(\d+) 枚目のスライドに、画像に変換できない要素が 1 つある$/, function (this: AssertWorld, slideNumber: number) {
  changeSlide(this, slideNumber, slide => ({ ...slide, body: HIDDEN_ELEMENT }))
})

Given('1 枚目のスライドに、ビルドに失敗する記述がある', function (this: AssertWorld) {
  changeSlide(this, 1, slide => ({ ...slide, body: BROKEN_BODY }))
})

// ---- アニメーション ----

Given(/^スライドの 3 つの要素に、data-pptx-animation の ([^・]+)・([^・]+)・(\S+) が 1 つずつ指定されている$/, async function (this: AssertWorld, first: string, second: string, third: string) {
  const elements = [first, second, third].map(type => `<div data-pptx-animation="${type}">${type} の要素</div>`)
  await createProject(this, [{ layout: 'plain', heading: '段階的な表示', body: elements.join('\n\n') }])
})

Given(/^1 枚目のスライドの要素に、data-pptx-animation の (\S+) が指定されている$/, async function (this: AssertWorld, animation: string) {
  const [first, second] = threeSlides()
  await createProject(this, [{ ...first, body: `<div data-pptx-animation="${animation}">段階的に表示する項目</div>` }, second])
})

Given('2 枚目のスライドに、CSS アニメーションのある要素がある', async function (this: AssertWorld) {
  const [first, second] = threeSlides()
  await createProject(this, [first, { ...second, body: '<div style="animation: fade-in 1s">装飾の要素</div>' }])
})

Given('2 枚目のスライドに、data-pptx-animation の指定が無い', function (this: AssertWorld) {
  assert.doesNotMatch(String(projectOf(this).slides[1]?.body), /data-pptx-animation/u)
})

// ---- 発表者ノート ----

Given(/^(\d+) 枚目のスライドに、「([^」]+)」と「([^」]+)」の 2 行の発表者ノートがある$/, function (this: AssertWorld, slideNumber: number, first: string, second: string) {
  changeSlide(this, slideNumber, slide => withNote(slide, [first, second]))
})

// 最後のスライドには 1 行のコメントで記載し、コメントの書き方の両方を確かめる
Given(/^(\d+) 枚目のスライドに、「([^」]+)」の発表者ノートがある$/, function (this: AssertWorld, slideNumber: number, note: string) {
  const isLast = slideNumber === projectOf(this).slides.length
  changeSlide(this, slideNumber, slide => isLast ? { ...slide, body: `${slide.body ?? ''}\n\n<!-- ${note} -->` } : withNote(slide, [note]))
})

Given('2 枚目のスライドに、発表者ノートが無い', function (this: AssertWorld) {
  assert.doesNotMatch(String(projectOf(this).slides[1]?.body), /<!--/u)
})

Given(/^2 枚目のスライドだけに、「([^」]+)」の発表者ノートがある$/, function (this: AssertWorld, note: string) {
  changeSlide(this, 2, slide => withNote(slide, [note]))
  assert.deepEqual(projectOf(this).slides.map(slide => slide.body?.includes('<!--') === true), [false, true])
})

// ---- 画像・テーマ・index.html・dist ----

const imageFiles = new WeakMap<AssertWorld, string>()

function placeImage(world: AssertWorld, name: string): void {
  const file = path.join(projectOf(world).directory, 'public', name)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, buildPng(400, 200, RED))
  imageFiles.set(world, file)
}

Given('スライドが、public\\/ の赤い画像を表示している', async function (this: AssertWorld) {
  await createProject(this, [{ layout: 'plain', heading: '製品の写真', body: '<img src="/photo.png" width="400" height="200">' }])
  placeImage(this, 'photo.png')
})

// 画像を表示するスライドは、ほかのスライドと同じ plain のレイアウトにする
Given('3 枚のスライドのうち、2 枚目だけが public\\/ の画像を表示している', async function (this: AssertWorld) {
  await createProject(this, HEADINGS.map(heading => ({ layout: 'plain', heading })))
  changeSlide(this, 2, slide => ({ ...slide, body: '<img src="/chart.png" width="400" height="200">' }))
  placeImage(this, 'chart.png')
})

// draw.io が書き出す SVG と同じように、図の文字を foreignObject の中の HTML で表示する
export function diagramSvg(label: string): string {
  return '<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="480px" height="270px" viewBox="0 0 480 270">'
    + '<rect x="60" y="75" width="360" height="120" rx="12" ry="12" fill="#dae8fc" stroke="#6c8ebf"/>'
    + '<switch><foreignObject style="overflow: visible; text-align: left;" pointer-events="none" width="100%" height="100%">'
    + '<div xmlns="http://www.w3.org/1999/xhtml" style="display: flex; align-items: center; justify-content: center; width: 358px; height: 1px; padding-top: 135px; margin-left: 61px;">'
    + `<div style="font-size: 48px; font-family: sans-serif; color: #000000; white-space: nowrap;">${label}</div></div></foreignObject>`
    + `<text x="240" y="150" fill="#000000" font-family="sans-serif" font-size="48px" text-anchor="middle">${label}</text></switch></svg>`
}

function placeDiagram(world: AssertWorld, label: string): void {
  const file = inWork(world, DIAGRAM_FILE)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, diagramSvg(label))
}

const DIAGRAM_BODY = '<img src="/flow.svg" width="400">'

Given('スライドの本文に、draw.io の図の SVG がある', async function (this: AssertWorld) {
  await createProject(this, [{ layout: 'plain', heading: '受注の流れ', body: DIAGRAM_BODY }])
  placeDiagram(this, '')
})

Given('画像を全面に表示するレイアウトのスライドに、draw.io の図の SVG が指定されている', async function (this: AssertWorld) {
  await createProject(this, [{ layout: 'image', heading: '受注の流れ', frontmatter: ['image: /flow.svg'] }])
  placeDiagram(this, '')
})

// 図のほかの画像を含めないように、すべてのスライドを plain のレイアウトにする
Given('2 枚目のスライドだけに、draw.io の図の SVG がある', function (this: AssertWorld) {
  const project = projectOf(this)
  writeProject(this, { ...project, slides: project.slides.map((slide, index) => ({ ...slide, layout: 'plain', ...(index === 1 && { body: DIAGRAM_BODY }) })) })
  placeDiagram(this, '')
})

Given(/^図に、「([^」]+)」の文字がある$/, function (this: AssertWorld, label: string) {
  placeDiagram(this, label)
})

// ---- 背景の写真 ----

// 位置と大きさの違いも比べられるように、左半分を赤、右半分を青にする
export const PHOTO = encodeTruecolorPng(400, 200, Buffer.concat(Array.from({ length: 400 * 200 }, (_value, index) => Buffer.from(index % 400 < 200 ? RED : BLUE))))

interface Background {
  readonly width: number
  readonly height: number
  readonly overlay: string
  readonly style: string
}

// @slidev/theme-default の cover レイアウトが、スライドの全体に指定する背景
export const COVER_BACKGROUND: Background = { width: 960, height: 540, overlay: 'linear-gradient(#0005, #0008)', style: 'background-size: cover; background-position: center; background-repeat: no-repeat' }
export const BODY_BACKGROUND: Background = { width: 400, height: 240, overlay: 'radial-gradient(#0003, #000c)', style: 'background-size: 50%; background-position: center; background-repeat: no-repeat' }

/**
写真を背景に指定した領域の HTML。overlay を省略すると、写真に色を重ねない
*/
export function photoArea({ width, height, style }: Background, url: string, overlay?: string): string {
  return `<div style="width: ${String(width)}px; height: ${String(height)}px; background-image: ${overlay === undefined ? '' : `${overlay}, `}url(${url}); ${style}"></div>`
}

function placePublicFile(world: AssertWorld, name: string, content: Buffer): void {
  const file = path.join(projectOf(world).directory, 'public', name)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

function placePhoto(world: AssertWorld): void {
  placePublicFile(world, 'photo.png', PHOTO)
}

Given('表紙のスライドの背景に、写真が指定されている', async function (this: AssertWorld) {
  await createProject(this, [{ layout: 'cover', heading: HEADINGS[0], frontmatter: ['background: /photo.png'], body: `# ${HEADINGS[0]}` }], 'theme')
  placePhoto(this)
})

Given('表紙のレイアウトが、背景の写真に半透明の黒を重ねる', function (this: AssertWorld) {
  const source = path.dirname(createRequire(path.join(PLUGIN_ROOT, 'assets/slidev/runtime/package.json')).resolve('@slidev/theme-default/package.json'))
  for (const name of ['layouts/cover.vue', 'layoutHelper.ts']) cpSync(path.join(source, name), inWork(this, `/work/theme/${name}`))
  cpSync(path.join(source, 'styles/layouts.css'), inWork(this, '/work/theme/styles/index.css'))
})

Given('スライドの本文に、写真を背景に指定した領域がある', async function (this: AssertWorld) {
  await createProject(this, [{ layout: 'plain', heading: HEADINGS[0], body: photoArea(BODY_BACKGROUND, '/photo.png') }])
  placePhoto(this)
})

Given('領域の写真に、外側ほど濃い半透明の黒が重なっている', function (this: AssertWorld) {
  changeSlide(this, 1, slide => ({ ...slide, body: photoArea(BODY_BACKGROUND, '/photo.png', BODY_BACKGROUND.overlay) }))
})

// 写真のほかの画像を含めないように、すべてのスライドを plain のレイアウトにする
Given('2 枚目のスライドだけに、半透明の黒を重ねた写真がある', function (this: AssertWorld) {
  const project = projectOf(this)
  const body = photoArea(BODY_BACKGROUND, '/photo.png', COVER_BACKGROUND.overlay)
  writeProject(this, { ...project, slides: project.slides.map((slide, index) => ({ ...slide, layout: 'plain', ...(index === 1 && { body }) })) })
  placePhoto(this)
})

// ---- 装飾（CSS の ::before と ::after）の背景の画像 ----

export const HEADING_DECORATION = { width: 120, height: 60, gap: 20 }
export const TEXT_COLOR: readonly [number, number, number] = [20, 140, 20]
export const ICON_COLOR = RED
const LIST_ITEM = '地域ごとの売上の合計を、前の年の同じ月の合計と比べる'

function decoratedArea(overlay?: string): string {
  const { width, height, style } = BODY_BACKGROUND
  return [
    '<div class="area"></div>',
    '',
    // playwright のテストダブルが、< で始まらない行を段落にするので、1 行で記述する
    `<style>.area { position: relative; width: ${String(width)}px; height: ${String(height)}px } .area::before { content: ""; position: absolute; inset: 0; background-image: ${overlay === undefined ? '' : `${overlay}, `}url(/photo.png); ${style} }</style>`,
  ].join('\n')
}

function listOf(text: string, decoration: string): string {
  const color = `rgb(${TEXT_COLOR.join(', ')})`
  return [
    `<ul class="items"><li>${text}</li></ul>`,
    '',
    '<style>',
    `.items li { list-style: none; width: 400px; margin: 0; padding: 0; font-size: 20px; color: ${color} }`,
    decoration,
    '</style>',
  ].join('\n')
}

const ICON_STYLE = 'content: ""; display: inline-block; width: 20px; height: 20px; margin-right: 8px; background: url(/icon.png) center / contain no-repeat'
const LIST_DECORATION = `.items li::before { ${ICON_STYLE} }`

Given('スライドの見出しに、写真を背景に指定した装飾がある', async function (this: AssertWorld) {
  const { width, height, gap } = HEADING_DECORATION
  const body = [
    '<h2 class="decorated">地域ごとの売上</h2>',
    '',
    '<style>',
    `.decorated { position: relative; margin: 0; padding: 16px 0 16px ${String(width + gap)}px; color: rgb(${TEXT_COLOR.join(', ')}); font-size: 24px; line-height: ${String(height - 32)}px }`,
    `.decorated::before { content: ""; position: absolute; left: 0; top: 0; width: ${String(width)}px; height: ${String(height)}px; background: url(/photo.png) center / cover }`,
    '</style>',
  ].join('\n')
  await createProject(this, [{ layout: 'plain', heading: HEADINGS[0], body }])
  placePhoto(this)
})

Given('スライドの本文に、写真を背景に指定した装飾がある', async function (this: AssertWorld) {
  await createProject(this, [{ layout: 'plain', heading: HEADINGS[0], body: decoratedArea() }])
  placePhoto(this)
})

Given('装飾の写真に、半透明の黒が重なっている', function (this: AssertWorld) {
  changeSlide(this, 1, slide => ({ ...slide, body: decoratedArea(COVER_BACKGROUND.overlay) }))
})

Given('スライドの本文に、記号の無い箇条書きがある', async function (this: AssertWorld) {
  await createProject(this, [{ layout: 'plain', heading: HEADINGS[0], body: listOf('売上', '') }])
})

Given('箇条書きの項目の先頭に、アイコンの画像を背景に指定した装飾がある', function (this: AssertWorld) {
  changeSlide(this, 1, slide => ({ ...slide, body: listOf('売上', LIST_DECORATION) }))
  placePublicFile(this, 'icon.png', buildPng(40, 40, ICON_COLOR))
})

Given('項目の文字が、2 行に折り返している', function (this: AssertWorld) {
  changeSlide(this, 1, slide => ({ ...slide, body: listOf(LIST_ITEM, LIST_DECORATION) }))
})

// 写真のほかの画像を含めないように、すべてのスライドを plain のレイアウトにする
Given('2 枚目のスライドだけに、写真を背景に指定した装飾がある', function (this: AssertWorld) {
  const project = projectOf(this)
  writeProject(this, { ...project, slides: project.slides.map((slide, index) => ({ ...slide, layout: 'plain', ...(index === 1 && { body: decoratedArea() }) })) })
  placePhoto(this)
})

Given('スライドの文の途中に、アイコンの画像を背景に指定した装飾が、文字と同じ行に並んでいる', async function (this: AssertWorld) {
  const body = `<p>今月の売上は、<span class="trend">前年の同じ月</span>を上回った。</p>\n\n<style>\n.trend::before { ${ICON_STYLE} }\n</style>`
  await createProject(this, [{ layout: 'plain', heading: HEADINGS[0], body }])
  placePublicFile(this, 'icon.png', buildPng(40, 40, ICON_COLOR))
})

Given('スライドが、ローカルのテーマのレイアウトを使用している', async function (this: AssertWorld) {
  await createProject(this, [{ layout: 'plain', heading: HEADINGS[0] }], 'theme')
})

async function placeIndexHtml(world: AssertWorld): Promise<void> {
  await createProject(world, [{ layout: 'plain', heading: HEADINGS[0] }])
  writeIndexHtml(projectOf(world), RED)
}

Given('index.html で、見出しの文字の色が赤に指定されている', async function (this: AssertWorld) {
  await placeIndexHtml(this)
})

Given('Slidev のプロジェクトに、利用者の作成した index.html がある', async function (this: AssertWorld) {
  await placeIndexHtml(this)
})

Given('dist に、利用者が作成したファイルだけがある', function (this: AssertWorld) {
  const directory = path.join(projectOf(this).directory, 'dist')
  mkdirSync(directory)
  writeFileSync(path.join(directory, 'keep.txt'), '利用者のファイル\n')
})

Given('dist に、利用者が以前にビルドした index.html がある', async function (this: AssertWorld) {
  await createProject(this, threeSlides())
  mkdirSync(path.join(projectOf(this).directory, 'dist'))
  writeFileSync(path.join(projectOf(this).directory, 'dist', 'index.html'), '<!DOCTYPE html><title>以前のビルド</title>\n')
})

// ---- 1 回目の変換と、その後の変更 ----

Given('3 枚のスライドが、PPTX に 1 回変換されている', async function (this: AssertWorld) {
  await placeThreeSlides(this)
  await convertOnce(this)
})

Given('スライドが、PPTX に 1 回変換されている', async function (this: AssertWorld) {
  await convertOnce(this)
})

Given('1 回目の変換で、警告は返っていない', function (this: AssertWorld) {
  const structured = firstResults.get(this)?.['structuredContent']
  assert.deepEqual(isRecord(structured) ? structured['warnings'] : undefined, [])
})

Given('2 枚目のスライドの見出しが、変換の後に変更されている', function (this: AssertWorld) {
  changeSlide(this, 2, slide => ({ ...slide, heading: '売上の内訳の改訂' }))
})

Given('3 枚目のスライドの本文が、変換の後に変更されている', function (this: AssertWorld) {
  changeSlide(this, 3, slide => ({ ...slide, body: CHANGED_BODY }))
})

Given('4 枚目のスライドが、変換の後に追加されている', function (this: AssertWorld) {
  addSlide(this, { layout: 'plain', heading: '付録' })
})

Given(/^スライドの画像が、変換の後、(?:青い|別の)画像に置き換えられている$/, function (this: AssertWorld) {
  const file = imageFiles.get(this)
  if (file === undefined) throw new Error('先に、画像を表示するスライドを作成してください')
  writeFileSync(file, REPLACED_IMAGE)
})

Given('テーマのレイアウトの見出しの色が、変換の後に変更されている', function (this: AssertWorld) {
  const layout = inWork(this, '/work/theme/layouts/plain.vue')
  writeFileSync(layout, `${readFileSync(layout, 'utf8')}\n<style scoped>\nh1 { color: rgb(255, 0, 255) !important; }\n</style>\n`)
})

Given('index.html の見出しの文字の色が、変換の後、青に変更されている', function (this: AssertWorld) {
  writeIndexHtml(projectOf(this), BLUE)
})

// ---- 変換できない環境と指定 ----

// 同じ名前のファイルがあると、ディレクトリを作成できない
Given('変換の結果を保存するディレクトリを作成できない', async function (this: AssertWorld) {
  await placeProject(this)
  mkdirSync(path.join(projectOf(this).directory, 'pptx'))
  writeFileSync(path.join(projectOf(this).directory, 'pptx', 'cache'), '')
})

Given('スライドの変換に必要な実行時依存が、インストールされていない', async function (this: AssertWorld) {
  await placeProject(this, TITLE, createSoftware({ runtime: false }))
})

Given('実行時依存とブラウザがインストールされていない環境に、Slidev のプロジェクトがある', async function (this: AssertWorld) {
  await placeProject(this, TITLE, createSoftware({ runtime: false }))
})

When('エージェントが、進捗の通知を指定して、スライドを PPTX に変換する', async function (this: AssertWorld) {
  await invokeToolWithProgress(this, 'slide_convert', { project_dir: PROJECT, out_path: '/work/talk.pptx' })
})

Given('PPTX の出力先に、同じ名前のディレクトリがある', async function (this: AssertWorld) {
  await placeProject(this)
  specifyTarget(this, { output: '/work/out.pptx' })
  mkdirSync(inWork(this, '/work/out.pptx'))
})

Given('指定するディレクトリに、slides.md が無い', function (this: AssertWorld) {
  specifyTarget(this, { project: '/work/empty' })
  mkdirSync(inWork(this, '/work/empty'), { recursive: true })
  useDoubles(this)
})

Given('Slidev のプロジェクトが、テーマを参照していない', function (this: AssertWorld) {
  specifyTarget(this, { project: '/work/old' })
  const directory = inWork(this, '/work/old')
  mkdirSync(directory, { recursive: true })
  writeFileSync(path.join(directory, 'package.json'), JSON.stringify({ name: 'old', private: true }))
  writeFileSync(path.join(directory, 'slides.md'), '---\ntheme: none\ntitle: 以前の資料\n---\n\n# 以前の資料\n')
  useDoubles(this)
})
