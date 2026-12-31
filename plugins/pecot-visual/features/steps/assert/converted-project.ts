/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { ensureProjectThemeLinked, linkedThemeDefaultDependencies } from '../../../cli/src/commands/slidev-project/linked-theme.js'
import { slideConvertDefaultDependencies } from '../../../cli/src/commands/slidev-to-pptx/convert.js'
import { pluginDependencyRoot } from '../../../cli/src/infra/_shared/dependency-root.js'
import { syncGeneratedFiles } from '../../../cli/src/infra/slidev-project/fs.js'
import type { ToolDefinition } from '../../../cli/src/mcp/server.js'
import { slideConvertTool } from '../../../cli/src/mcp/tools/slide-convert.js'
import { createCachePipeline, spawnSuccess } from '../../../cli/tests/_helpers/conversion-doubles.js'
import { buildPng } from '../../../cli/tests/_helpers/image-fixture.js'
import { connectInProcess, inWork, localizeInput } from './in-process-server.js'
import { recordProjectFiles } from './project-files.js'
import { chromiumDoubles, createSoftware, NPM_UNREACHABLE, runtimeDoubles, startBrowser, type Software } from './required-software.js'
import { callTool, invokeToolWithProgress, isRecord, resultOf, useCaller, type ToolCallResult } from './tool-call.js'
import { CALL_TIMEOUT_MS, copyTheme, createProjectDirectory, withServer } from './visual.js'

const PROJECT = '/work/talk'
const RED: readonly [number, number, number] = [220, 20, 20]
const BLUE: readonly [number, number, number] = [20, 20, 220]
export const REPLACED_IMAGE = buildPng(400, 200, BLUE)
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

function writeSlides(project: Project, slides: readonly Slide[]): void {
  const blocks = slides.map((slide, index) => [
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
async function createProject(world: AssertWorld, slides: readonly Slide[], options: { readonly settings?: readonly string[], readonly themeName?: string } = {}): Promise<void> {
  const directory = await createProjectDirectory(world, { name: 'talk', ...(options.themeName !== undefined && { themeName: options.themeName }) })
  const lines = readFileSync(path.join(directory, 'slides.md'), 'utf8').split('\n')
  const settings = lines.slice(1, lines.indexOf('---', 1)).filter(line => !line.startsWith('src:'))
  const project = { directory, settings: [...settings, ...(options.settings ?? [])] }
  projects.set(world, project)
  writeSlides(project, slides)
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
  const project = { directory, settings: [`theme: ${themeName}`, `title: ${title}`] }
  projects.set(world, project)
  writeSlides(project, threeSlides())
  useDoubles(world, software)
}

async function convertOnce(world: AssertWorld): Promise<ToolCallResult> {
  const result = await callTool(world, 'slide_convert', { project_dir: PROJECT, out_path: '/work/first.pptx' })
  world.attach(JSON.stringify(result, undefined, 2), { mediaType: 'application/json', fileName: '1 回目の slide_convert の結果' })
  assert.notEqual(result['isError'], true)
  return result
}

Given(/^Slidev のプロジェクト `\/work\/talk` に 3 枚のスライドがあり、2 枚目はクリックを 1 回すると項目を表示する$/, async function (this: AssertWorld) {
  const [first, second, third] = threeSlides()
  await createProject(this, [first, { ...second, body: CLICK_BODY }, third])
})

// 発表者ノートは、スライドの本文の末尾のコメントに記載する
function withNote(slide: Slide, lines: readonly string[]): Slide {
  return { ...slide, body: [slide.body ?? '', '<!--', ...lines, '-->'].join('\n') }
}

Given(/^Slidev のプロジェクト `\/work\/talk` に 3 枚のスライドがあり、1 枚目に `([^`]+)` と `([^`]+)` の 2 行の発表者ノートを記載している$/, async function (this: AssertWorld, line1: string, line2: string) {
  const [first, second, third] = threeSlides()
  await createProject(this, [withNote(first, [line1, line2]), second, third])
})

Given(/^3 枚目のスライドには、`([^`]+)` の発表者ノートを記載している$/, function (this: AssertWorld, note: string) {
  appendFileSync(path.join(projectOf(this).directory, 'slides.md'), `\n<!-- ${note} -->\n`)
})

Given('2 枚目のスライドには、発表者ノートを記載していない', function (this: AssertWorld) {
  const slides = readFileSync(path.join(projectOf(this).directory, 'slides.md'), 'utf8')
  const [, second, third] = threeSlides()
  const start = slides.indexOf(`heading: ${second.heading}`)
  const end = slides.indexOf(`heading: ${third.heading}`)
  assert.ok(start !== -1 && end > start)
  assert.doesNotMatch(slides.slice(start, end), /<!--/u)
})

Given(/^Slidev のプロジェクト `\/work\/talk` の 1 枚目は、クリックを 1 回すると項目を表示し、`([^`]+)` の発表者ノートを記載している$/, async function (this: AssertWorld, note: string) {
  const [first, second] = threeSlides()
  await createProject(this, [withNote({ ...second, body: CLICK_BODY }, [note]), first])
})

Given(/^Slidev のプロジェクト `\/work\/talk` の 1 枚目に、`([^`]+)` の発表者ノートを記載している$/, async function (this: AssertWorld, note: string) {
  const [first, second] = threeSlides()
  await createProject(this, [withNote(first, [note]), second])
})

Given(/^Slidev のプロジェクト `\/work\/talk` に、文字 `([^`]+)` から `([^`]+)` へのリンクを含むスライドがある$/, async function (this: AssertWorld, text: string, url: string) {
  await createProject(this, [{ layout: 'link', heading: '関連リソース', frontmatter: ['cards:', `  - title: ${text}`, `    url: ${url}`] }])
})

Given(/^Slidev のプロジェクト `\/work\/talk` に 3 枚のスライドがあり、`slides\.md` に `routerMode: hash` を指定している$/, async function (this: AssertWorld) {
  await createProject(this, threeSlides(), { settings: ['routerMode: hash'] })
})

// テーマの cover の見出しだけが、本文と異なるフォントを使用する
Given(/^Slidev のプロジェクト `\/work\/talk` の 1 枚目は本文のフォントだけを使用し、2 枚目は見出しのフォントも使用している$/, async function (this: AssertWorld) {
  await createProject(this, [{ layout: 'end', heading: 'Summary' }, { layout: 'cover', heading: 'Report', frontmatter: ['subtitle: Sales'] }])
})

Given(/^Slidev のプロジェクト `\/work\/talk` に、3 つの要素へ `data-pptx-animation` の `([^`]+)`・`([^`]+)`・`([^`]+)` を 1 つずつ指定したスライドがある$/, async function (this: AssertWorld, first: string, second: string, third: string) {
  const elements = [first, second, third].map(type => `<div data-pptx-animation="${type}">${type} の要素</div>`)
  await createProject(this, [{ layout: 'plain', heading: '段階的な表示', body: elements.join('\n\n') }])
})

Given(/^Slidev のプロジェクト `\/work\/talk` に 3 枚のスライドがある$/, async function (this: AssertWorld) {
  await placeProject(this)
})

Given(/^Slidev のプロジェクト `\/work\/talk` の `slides\.md` に、タイトルとして `([^`]+)` を記載している$/, async function (this: AssertWorld, title: string) {
  await placeProject(this, title)
})

Given(/^3 枚のスライドがある Slidev のプロジェクト `\/work\/talk` を、(?:エージェントが )?`slide_convert` で 1 回変換(?:している|した)$/, async function (this: AssertWorld) {
  await createProject(this, threeSlides())
  await convertOnce(this)
})

Given('利用者が 3 枚目の本文を変更した', function (this: AssertWorld) {
  const [first, second, third] = threeSlides()
  writeSlides(projectOf(this), [first, second, { ...third, body: CHANGED_BODY }])
})

Given('その後に、2 枚目の見出しを変更している', function (this: AssertWorld) {
  const [first, second, third] = threeSlides()
  writeSlides(projectOf(this), [first, { ...second, heading: '売上の内訳の改訂' }, third])
})

Given(/^Slidev のプロジェクト `\/work\/talk` に、`public\/photo\.png` の赤い画像を表示するスライドがある$/, async function (this: AssertWorld) {
  await createProject(this, [{ layout: 'plain', heading: '製品の写真', body: '<img src="/photo.png" width="400" height="200">' }])
  mkdirSync(path.join(projectOf(this).directory, 'public'), { recursive: true })
  writeFileSync(path.join(projectOf(this).directory, 'public', 'photo.png'), buildPng(400, 200, RED))
})

Given(/^`slide_convert` で 1 回変換した後に、`public\/photo\.png` を青い画像に差し替えている$/, async function (this: AssertWorld) {
  await convertOnce(this)
  writeFileSync(path.join(projectOf(this).directory, 'public', 'photo.png'), REPLACED_IMAGE)
})

// 画像を表示するスライドは、ほかのスライドと同じ plain のレイアウトにする
Given(/^Slidev のプロジェクト `\/work\/talk` の 3 枚のうち、2 枚目だけが `public\/chart\.png` を表示している$/, async function (this: AssertWorld) {
  const plain = HEADINGS.map(heading => ({ layout: 'plain', heading }))
  await createProject(this, plain.map((slide, index) => (index === 1 ? { ...slide, body: '<img src="/chart.png" width="400" height="200">' } : slide)))
  mkdirSync(path.join(projectOf(this).directory, 'public'), { recursive: true })
  writeFileSync(path.join(projectOf(this).directory, 'public', 'chart.png'), buildPng(400, 200, RED))
})

Given('利用者が `public\\/chart.png` を別の画像に置き換えた', function (this: AssertWorld) {
  writeFileSync(path.join(projectOf(this).directory, 'public', 'chart.png'), REPLACED_IMAGE)
})

Given(/^Slidev のプロジェクト `\/work\/talk` は、ローカルのパス `file:\/work\/theme` でテーマを参照している$/, async function (this: AssertWorld) {
  await createProject(this, [{ layout: 'plain', heading: HEADINGS[0] }], { themeName: 'theme' })
})

Given('`slide_convert` で 1 回変換した後に、テーマのレイアウトの見出しの色を変更している', async function (this: AssertWorld) {
  await convertOnce(this)
  const layout = inWork(this, '/work/theme/layouts/plain.vue')
  writeFileSync(layout, `${readFileSync(layout, 'utf8')}\n<style scoped>\nh1 { color: rgb(255, 0, 255) !important; }\n</style>\n`)
})

function writeIndexHtml(project: Project, [red, green, blue]: readonly [number, number, number]): void {
  writeFileSync(path.join(project.directory, 'index.html'), `<head>\n<style>\nh1 { color: rgb(${String(red)}, ${String(green)}, ${String(blue)}) !important; }\n</style>\n</head>\n`)
}

Given(/^Slidev のプロジェクト `\/work\/talk` に、(?:利用者の|見出しの文字の色を赤に指定した) `index\.html` がある$/, async function (this: AssertWorld) {
  await createProject(this, [{ layout: 'plain', heading: HEADINGS[0] }])
  writeIndexHtml(projectOf(this), RED)
})

Given(/^`\/work\/talk\/dist` に、`keep\.txt` だけがある$/, function (this: AssertWorld) {
  const directory = path.join(projectOf(this).directory, 'dist')
  mkdirSync(directory)
  writeFileSync(path.join(directory, 'keep.txt'), '利用者のファイル\n')
})

// 存在しないファイルの import は、slidev build が失敗する
Given(/^`\/work\/talk` の 1 枚目のスライドに、ビルドに失敗する記述がある$/, function (this: AssertWorld) {
  writeSlides(projectOf(this), [{ layout: 'plain', heading: HEADINGS[0], body: '<script setup>\nimport \'./missing.js\'\n</script>' }])
})

Given(/^エージェントが `slide_convert` で `\/work\/talk` を 1 回変換した$/, async function (this: AssertWorld) {
  await convertOnce(this)
})

Given('利用者が `index.html` の見出しの文字の色を青に変更した', function (this: AssertWorld) {
  writeIndexHtml(projectOf(this), BLUE)
})

function slidesWithTotal(): readonly Slide[] {
  const [first, second, third] = threeSlides()
  return [{ ...first, body: '総数は{{ $slidev.nav.total }}枚' }, second, third]
}

Given(/^Slidev のプロジェクト `\/work\/talk` に 3 枚のスライドがあり、1 枚目はスライドの総数を表示している$/, async function (this: AssertWorld) {
  await createProject(this, slidesWithTotal())
})

Given('`slide_convert` で 1 回変換した後に、4 枚目のスライドを追加している', async function (this: AssertWorld) {
  await convertOnce(this)
  writeSlides(projectOf(this), [...slidesWithTotal(), { layout: 'plain', heading: '付録' }])
})

Given(/^Slidev のプロジェクト `\/work\/talk` の `slides\.md` に、見出しが `([^`]+)` と `([^`]+)` の 2 枚のスライドがこの順にある$/, async function (this: AssertWorld, first: string, second: string) {
  await createProject(this, [{ layout: 'plain', heading: first }, { layout: 'plain', heading: second }])
})

Given(/^Slidev のプロジェクト `\/work\/talk` の 1 枚目に、`data-pptx-animation="([^"]+)"` を指定した要素がある$/, async function (this: AssertWorld, animation: string) {
  const [first, second] = threeSlides()
  await createProject(this, [{ ...first, body: `<div data-pptx-animation="${animation}">段階的に表示する項目</div>` }, second])
})

Given(/^Slidev のプロジェクト `\/work\/talk` の 2 枚目に、CSS アニメーションのある要素がある$/, async function (this: AssertWorld) {
  const [first, second] = threeSlides()
  await createProject(this, [first, { ...second, body: '<div style="animation: fade-in 1s">装飾の要素</div>' }])
})

Given(/^`\/work\/talk` の 2 枚目に、`data-pptx-animation` の指定が無い$/, function (this: AssertWorld) {
  const slides = readFileSync(path.join(projectOf(this).directory, 'slides.md'), 'utf8')
  assert.doesNotMatch(slides, /data-pptx-animation/u)
})

Given(/^Slidev のプロジェクト `\/work\/talk` に、2 枚のスライドがある$/, async function (this: AssertWorld) {
  const [first, second] = threeSlides()
  await createProject(this, [first, second])
})

Given(/^2 枚目のスライドだけに、`([^`]+)` の発表者ノートを記載している$/, function (this: AssertWorld, note: string) {
  const [first, second] = threeSlides()
  writeSlides(projectOf(this), [first, withNote(second, [note])])
})

Given(/^Slidev のプロジェクト `\/work\/talk` の `dist` に、利用者が以前にビルドした `index\.html` がある$/, async function (this: AssertWorld) {
  await createProject(this, threeSlides())
  mkdirSync(path.join(projectOf(this).directory, 'dist'))
  writeFileSync(path.join(projectOf(this).directory, 'dist', 'index.html'), '<!DOCTYPE html><title>以前のビルド</title>\n')
})

// 表示しない .point-number は、画像への変換で大きさを取得できずに失敗する
const HIDDEN_ELEMENT = '<div class="point-number" style="display: none">2</div>'

Given(/^Slidev のプロジェクト `\/work\/talk` の 1 枚目に、画像への変換に失敗する要素が 1 つある$/, async function (this: AssertWorld) {
  const [first, second] = threeSlides()
  await createProject(this, [{ ...first, body: HIDDEN_ELEMENT }, second])
})

Given(/^Slidev のプロジェクト `\/work\/talk` の 2 枚目に、画像への変換に失敗する要素が 1 つある$/, async function (this: AssertWorld) {
  const [first, second, third] = threeSlides()
  await createProject(this, [first, { ...second, body: HIDDEN_ELEMENT }, third])
})

Given(/^3 枚のスライドがある Slidev のプロジェクト `\/work\/talk` を、`slide_convert` で 1 回変換し、警告は返っていない$/, async function (this: AssertWorld) {
  await placeProject(this)
  const result = await convertOnce(this)
  const structured = result['structuredContent']
  assert.deepEqual(isRecord(structured) ? structured['warnings'] : undefined, [])
})

// 同じ名前のファイルがあると、ディレクトリを作成できない
Given(/^Slidev のプロジェクト `\/work\/talk` で、変換の結果を保存する `pptx\/cache` にディレクトリを作成できない$/, async function (this: AssertWorld) {
  await placeProject(this)
  mkdirSync(path.join(projectOf(this).directory, 'pptx'))
  writeFileSync(path.join(projectOf(this).directory, 'pptx', 'cache'), '')
})

Given('実行時依存とブラウザがインストールされていない環境に、Slidev のプロジェクトがある', async function (this: AssertWorld) {
  await placeProject(this, TITLE, createSoftware({ runtime: false }))
})

When('エージェントが、進捗の通知を指定して、スライドを PPTX に変換する', async function (this: AssertWorld) {
  await invokeToolWithProgress(this, 'slide_convert', { project_dir: PROJECT, out_path: '/work/talk.pptx' })
})

Then('PPTX が作成される', function (this: AssertWorld) {
  const file = inWork(this, '/work/talk.pptx')
  assert.deepEqual({ failed: resultOf(this)['isError'] === true, created: existsSync(file) }, { failed: false, created: true }, JSON.stringify(resultOf(this)))
})

Given(/^Slidev のプロジェクト `\/work\/talk` があり、実行時依存がインストールされておらず、npm のレジストリに接続できない$/, async function (this: AssertWorld) {
  await placeProject(this, TITLE, createSoftware({ runtime: false, runtimeFailure: NPM_UNREACHABLE }))
})

Given(/^ディレクトリ `\/work\/empty` に `slides\.md` が無い$/, function (this: AssertWorld) {
  mkdirSync(inWork(this, '/work/empty'), { recursive: true })
  useDoubles(this)
})

Given(/^Slidev のプロジェクト `\/work\/old` は、テーマを参照していない$/, function (this: AssertWorld) {
  const directory = inWork(this, '/work/old')
  mkdirSync(directory, { recursive: true })
  writeFileSync(path.join(directory, 'package.json'), JSON.stringify({ name: 'old', private: true }))
  writeFileSync(path.join(directory, 'slides.md'), '---\ntheme: none\ntitle: 以前の資料\n---\n\n# 以前の資料\n')
  useDoubles(this)
})

Given(/^Slidev のプロジェクト `\/work\/talk` があり、出力先の `\/work\/out\.pptx` という名前のディレクトリが存在する$/, async function (this: AssertWorld) {
  await placeProject(this)
  mkdirSync(inWork(this, '/work/out.pptx'))
})
