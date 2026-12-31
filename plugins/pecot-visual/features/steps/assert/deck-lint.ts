/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'
import type { Client } from '@modelcontextprotocol/client'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { slideSyncTool } from '../../../cli/src/mcp/tools/slide-sync.js'
import { connectInProcess, inWork, localizeInput, useInProcess } from './in-process-server.js'
import { recordProjectFiles } from './project-files.js'
import { createSoftware, runtimeDoubles } from './required-software.js'
import { specifyTarget, targetOf } from './slide-operation.js'
import { isRecord, resultOf, structuredOf, useCaller, type ToolCallResult } from './tool-call.js'
import { CALL_TIMEOUT_MS, createProjectDirectory, setMaxCharsToWarn, isBuiltServerUsed, withServer } from './visual.js'

const PROJECT = '/work/talk'
const THEME_PACKAGE = 'slidev-theme-pecotv-test-declared'
const LONG_HEADING = 'これはとても長い見出しで二十文字を超えてしまう例です'
const THEME_LINE = /^theme:.*$/m
const VALID_FRONTMATTER = 'slidev-pages-lint/valid-frontmatter'
const MAX_CHARS = 'text-constraints/max-chars'
const UNCLOSED_QUOTE = '"'
const SALES_PAGE = 'pages/sales.md'
const USER_LAYOUT = '<template><slot /></template>\n'

// 「その違反」が指すページ
const violatedFiles = new WeakMap<AssertWorld, string>()
const longPages = new WeakMap<AssertWorld, string>()

interface Violation {
  readonly file: string
  readonly line: number
  readonly rule: string
  readonly message: string
}

function projectFile(world: AssertWorld, ...names: readonly string[]): string {
  return path.join(inWork(world, PROJECT), ...names)
}

function writePage(world: AssertWorld, name: string, heading: string): void {
  const file = projectFile(world, 'pages', name)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `---\nlayout: plain\nheading: ${heading}\n---\n`)
}

function rewriteSlides(world: AssertWorld, change: (text: string) => string): void {
  const file = projectFile(world, 'slides.md')
  const text = readFileSync(file, 'utf8')
  const changed = change(text)
  if (changed === text) throw new Error('slides.md の内容が変わりません')
  writeFileSync(file, changed)
}

export function registerPages(world: AssertWorld, names: readonly string[]): void {
  rewriteSlides(world, text => text + names.map(name => `\n---\nsrc: ./pages/${name}\n---\n`).join(''))
}

// slides.md の title の行を外し、theme の行の前か後に書く
function placeTitle(world: AssertWorld, title: string, position: 'before' | 'after'): void {
  rewriteSlides(world, text => text
    .replace(/^title:.*\n/m, '')
    .replace(THEME_LINE, theme => (position === 'before' ? `${title}\n${theme}` : `${theme}\n${title}`)))
}

// 接続の種類にかかわらず、呼び出しの直前の内容を記録する。slide_sync の実行時依存は、テストダブルを使用する
function useRecordedCaller(world: AssertWorld, server: 'built' | 'in-process'): void {
  const sync = slideSyncTool(undefined, () => runtimeDoubles(createSoftware()))
  useCaller(world, async (name, input) => {
    recordProjectFiles(world)
    const request = { name, arguments: localizeInput(world, input) }
    const send = async (client: Client): Promise<ToolCallResult> => await client.callTool(request, { timeout: CALL_TIMEOUT_MS })
    return server === 'built' ? await withServer(world, send) : await send(await connectInProcess(world, [sync]))
  })
}

export async function createProject(world: AssertWorld, server: 'built' | 'in-process' = isBuiltServerUsed(world) ? 'built' : 'in-process', prepareTheme?: (theme: string) => void): Promise<void> {
  await createProjectDirectory(world, { name: 'talk', themeName: 'theme', ...prepareTheme !== undefined && { prepareTheme } })
  useRecordedCaller(world, server)
}

// 前の Given が Slidev のプロジェクトを配置していなければ、作成する
async function ensureProject(world: AssertWorld): Promise<void> {
  if (!existsSync(inWork(world, targetOf(world).project))) await createProject(world)
}

export function violationsOf(world: AssertWorld): readonly Violation[] {
  const { violations } = structuredOf(world)
  const entries: readonly unknown[] = Array.isArray(violations) ? violations : []
  return entries.filter(entry => isRecord(entry)).map(entry => ({
    file: String(entry['file']),
    line: Number(entry['line']),
    rule: String(entry['rule']),
    message: String(entry['message']),
  }))
}

function violationOf(world: AssertWorld, file: string, rule: string): Violation {
  const found = violationsOf(world).find(violation => violation.file === file && violation.rule === rule)
  assert.ok(found !== undefined, `${file} の ${rule} の違反がありません: ${JSON.stringify(structuredOf(world))}`)
  return found
}

function assertLocated(world: AssertWorld, file: string, rule: string): void {
  const { line, message } = violationOf(world, file, rule)
  assert.ok(line > 0 && message !== '', JSON.stringify({ line, message }))
}

function assertExplained(world: AssertWorld, expected: readonly string[]): void {
  const file = violatedFiles.get(world)
  const messages = violationsOf(world).filter(violation => violation.file === file).map(violation => violation.message)
  assert.ok(messages.some(message => expected.every(text => message.includes(text))), `${String(file)} の違反に ${expected.join('・')} の記載がありません: ${JSON.stringify(messages)}`)
}

function lineOf(world: AssertWorld, file: string, text: string): number {
  return readFileSync(projectFile(world, file), 'utf8').split('\n').findIndex(line => line.includes(text)) + 1
}

export function placeUserLayout(world: AssertWorld): void {
  const directory = path.join(inWork(world, targetOf(world).project), 'layouts')
  mkdirSync(directory, { recursive: true })
  writeFileSync(path.join(directory, 'sales-summary.vue'), USER_LAYOUT)
}

function placeLongPage(world: AssertWorld, name: string): void {
  writePage(world, name, LONG_HEADING)
  longPages.set(world, `pages/${name}`)
}

function longPageOf(world: AssertWorld): string {
  const page = longPages.get(world)
  if (page === undefined) throw new Error('先に、見出しが文字数の上限を超えたページを作成してください')
  return page
}

async function placeProjectWithoutTheme(world: AssertWorld): Promise<void> {
  await createProject(world)
  rmSync(projectFile(world, 'node_modules', THEME_PACKAGE))
}

// ---- 事前条件 ----

Given(/^Slidev のプロジェクト `\/work\/talk` の `node_modules` に、`slides\.md` の `theme` に指定したテーマは無い$/, async function (this: AssertWorld) {
  await placeProjectWithoutTheme(this)
})

Given('slides.md に指定したテーマが、node_modules に無い', async function (this: AssertWorld) {
  await placeProjectWithoutTheme(this)
})

Given('指定するディレクトリが存在しない', function (this: AssertWorld) {
  specifyTarget(this, { project: '/work/none' })
  assert.equal(existsSync(inWork(this, '/work/none')), false)
  useInProcess(this)
})

Given('Slidev のプロジェクトに、利用者の作成したレイアウトがある', async function (this: AssertWorld) {
  await ensureProject(this)
  placeUserLayout(this)
})

Given('テーマが、ページの見出しの文字数の上限を定めている', async function (this: AssertWorld) {
  await createProject(this)
  const declaration = readFileSync(inWork(this, '/work/theme/pecot-theme.json'), 'utf8')
  assert.ok(declaration.includes(MAX_CHARS))
})

Given('テーマが、見出しの文字数の違反の重大度を、警告に指定している', async function (this: AssertWorld) {
  await createProject(this, 'in-process', setMaxCharsToWarn)
})

Given('サブディレクトリのページの見出しが、文字数の上限を超えている', function (this: AssertWorld) {
  placeLongPage(this, 'sales/long.md')
  registerPages(this, ['sales/long.md'])
})

Given('slides.md に登録したページの見出しが、文字数の上限を超えている', function (this: AssertWorld) {
  placeLongPage(this, 'long.md')
  registerPages(this, ['long.md'])
})

Given('ページの見出しが、文字数の上限を超えている', function (this: AssertWorld) {
  placeLongPage(this, 'long.md')
})

Given('slides.md が、存在しないページを参照している', function (this: AssertWorld) {
  registerPages(this, ['none.md'])
})

Given('Slidev のプロジェクトに、テーマのすべてのレイアウトの見本から作成したページだけがある', async function (this: AssertWorld) {
  await createProject(this)
  const directory = inWork(this, PROJECT)
  const files = await withServer(this, async (client) => {
    const theme = await client.callTool({ name: 'slide_theme', arguments: { dir: directory } }, { timeout: CALL_TIMEOUT_MS })
    const layouts: unknown = isRecord(theme.structuredContent) ? theme.structuredContent['layouts'] : undefined
    const names = (Array.isArray(layouts) ? layouts : []).filter(entry => isRecord(entry)).map(entry => String(entry['layout']))
    for (const layout of names) {
      const page = await client.callTool({ name: 'slide_page', arguments: { dir: directory, layout, file: `all-${layout}` } }, { timeout: CALL_TIMEOUT_MS })
      assert.notEqual(page.isError, true, JSON.stringify(page.content))
    }
    return names.map(layout => `all-${layout}.md`)
  })
  assert.notEqual(files.length, 0)
  registerPages(this, files)
})

Given(/^ページの見出しに、引用符の無い「([^」]+)」が記述されている$/, async function (this: AssertWorld, heading: string) {
  await createProject(this)
  writePage(this, 'sales.md', heading)
})

Given(/^slides\.md のタイトルに、引用符の無い「([^」]+)」が記述されている$/, async function (this: AssertWorld, title: string) {
  await createProject(this)
  placeTitle(this, `title: ${title}`, 'after')
})

Given('slides.md で、テーマの指定の前の行に、引用符を閉じていないタイトルが記述されている', async function (this: AssertWorld) {
  await ensureProject(this)
  placeTitle(this, `title: ${UNCLOSED_QUOTE}売上の報告`, 'before')
})

Given(/^Slidev のプロジェクト `\/work\/talk` に、ページ `pages\/sales\.md` がある$/, async function (this: AssertWorld) {
  await createProject(this)
  writePage(this, 'sales.md', '売上の内訳')
})

// ---- 違反 ----

Then(/^結果の `violations` に、`([^`]+)` の違反が記載される$/, function (this: AssertWorld, file: string) {
  assert.ok(violationsOf(this).some(violation => violation.file === file), JSON.stringify(structuredOf(this)))
  violatedFiles.set(this, file)
})

Then('見出しの文字数の違反が、ページのパス・行番号・内容と一緒に返る', function (this: AssertWorld) {
  assertLocated(this, longPageOf(this), MAX_CHARS)
})

Then('存在しないページを参照する違反が、slides.md の行番号・内容と一緒に返る', function (this: AssertWorld) {
  assertLocated(this, 'slides.md', 'slidev-pages-lint/no-missing-page')
})

Then('ページの YAML の誤りが、誤りのある行番号と一緒に違反として返る', function (this: AssertWorld) {
  assert.equal(violationOf(this, SALES_PAGE, VALID_FRONTMATTER).line, lineOf(this, SALES_PAGE, 'heading:'))
})

Then('違反の内容に、値を引用符で囲む案内が記載される', function (this: AssertWorld) {
  assert.match(violationOf(this, SALES_PAGE, VALID_FRONTMATTER).message, /enclose .* in quotes/)
})

Then('slides.md の YAML の誤りが、違反として返る', function (this: AssertWorld) {
  assert.notEqual(resultOf(this)['isError'], true, JSON.stringify(resultOf(this)))
  violationOf(this, 'slides.md', VALID_FRONTMATTER)
})

function outcomeOf(world: AssertWorld): Readonly<Record<string, unknown>> {
  return { isSuccess: resultOf(world)['isError'] !== true, outcome: structuredOf(world)['outcome'] }
}

Then('違反の無いことが返る', function (this: AssertWorld) {
  assert.deepEqual({ ...outcomeOf(this), violations: structuredOf(this)['violations'] }, { isSuccess: true, outcome: 'clean', violations: [] })
})

Then('違反のあることが、エラーではない結果で返る', function (this: AssertWorld) {
  assert.deepEqual(outcomeOf(this), { isSuccess: true, outcome: 'violations' })
})

Then(/^重大度が(エラー|警告)の違反が (\d+) 件になる$/, function (this: AssertWorld, severity: string, count: number) {
  const { errorCount, warningCount } = structuredOf(this)
  assert.equal(severity === 'エラー' ? errorCount : warningCount, count)
})

Then('その違反に、`slides.md` に `src:` を追加する案内が記載される', function (this: AssertWorld) {
  assertExplained(this, ['add a src: entry to slides.md'])
})

Then('その違反に、{int} 行目の `---` を削除する案内が記載される', function (this: AssertWorld, line: number) {
  assertExplained(this, [`(line ${String(line)})`, 'remove `---`'])
})

Then('その違反に、`clicks: {int}` が必要なことが記載される', function (this: AssertWorld, clicks: number) {
  assertExplained(this, [`require clicks: ${String(clicks)};`])
})

Then('その違反に、図形 `none` が図に無いことが記載される', function (this: AssertWorld) {
  assertExplained(this, ['cell not found in the diagram: none'])
})

Then('その違反に、`heading` の文字数 {int} と上限 {int} が記載される', function (this: AssertWorld, count: number, limit: number) {
  assertExplained(this, [`heading: ${String(count)} chars (max: ${String(limit)})`])
})

Then('その違反に、`cards` の件数 {int} と上限 {int} が記載される', function (this: AssertWorld, count: number, limit: number) {
  assertExplained(this, [`cards: ${String(count)} array items (max: ${String(limit)})`])
})

Then('その違反に、項目の名前 `body` と、具体的な変化を説明する案内が記載される', function (this: AssertWorld) {
  assertExplained(this, ['body: ', '具体的な変化を説明する'])
})
