/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'
import type { Client } from '@modelcontextprotocol/client'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { connectInProcess, inWork, localizeInput, useInProcess } from './in-process-server.js'
import { isRecord, resultOf, structuredOf, useCaller, type ToolCallResult } from './tool-call.js'
import { CALL_TIMEOUT_MS, createTalkDirectory, setMaxCharsToWarn, withServer } from './visual.js'

const TALK = '/work/talk'
const THEME_PACKAGE = 'slidev-theme-pecotv-test-declared'
const LONG_HEADING = 'これはとても長い見出しで二十文字を超えてしまう例です'
const THEME_LINE = /^theme:.*$/m
const VALID_FRONTMATTER = 'slidev-pages-lint/valid-frontmatter'

interface Violation {
  readonly file: string
  readonly line: number
  readonly rule: string
  readonly message: string
}

// ツールを呼び出す直前の、Slidev のプロジェクトのファイルの内容
const before = new WeakMap<AssertWorld, ReadonlyMap<string, string>>()

function talkFile(world: AssertWorld, ...names: readonly string[]): string {
  return path.join(inWork(world, TALK), ...names)
}

// シンボリックリンクの先は読まない。node_modules のリンクの先は、Slidev のプロジェクトの外にある
function readFiles(root: string, relative = ''): ReadonlyMap<string, string> {
  const entries = readdirSync(path.join(root, relative), { withFileTypes: true }).toSorted((a, b) => a.name.localeCompare(b.name))
  return new Map(entries.flatMap((entry): readonly (readonly [string, string])[] => {
    const name = path.join(relative, entry.name)
    if (entry.isSymbolicLink()) return [[name, `-> ${readlinkSync(path.join(root, name))}`]]
    return entry.isDirectory() ? [...readFiles(root, name)] : [[name, readFileSync(path.join(root, name), 'base64')]]
  }))
}

function writePage(world: AssertWorld, name: string, heading: string): void {
  const file = talkFile(world, 'pages', name)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `---\nlayout: plain\nheading: ${heading}\n---\n`)
}

function rewriteSlides(world: AssertWorld, change: (text: string) => string): void {
  const file = talkFile(world, 'slides.md')
  const text = readFileSync(file, 'utf8')
  const changed = change(text)
  if (changed === text) throw new Error('slides.md の内容が変わりません')
  writeFileSync(file, changed)
}

function registerPages(world: AssertWorld, names: readonly string[]): void {
  rewriteSlides(world, text => text + names.map(name => `\n---\nsrc: ./pages/${name}\n---\n`).join(''))
}

// slides.md の title の行を外し、theme の行の前か後に書く
function placeTitle(world: AssertWorld, title: string, position: 'before' | 'after'): void {
  rewriteSlides(world, text => text
    .replace(/^title:.*\n/m, '')
    .replace(THEME_LINE, theme => (position === 'before' ? `${title}\n${theme}` : `${theme}\n${title}`)))
}

// 接続の種類にかかわらず、呼び出しの直前の内容を記録する
function useRecordedCaller(world: AssertWorld, server: 'built' | 'in-process'): void {
  useCaller(world, async (name, input) => {
    before.set(world, readFiles(inWork(world, TALK)))
    const request = { name, arguments: localizeInput(world, input) }
    const send = async (client: Client): Promise<ToolCallResult> => await client.callTool(request, { timeout: CALL_TIMEOUT_MS })
    return server === 'built' ? await withServer(world, send) : await send(await connectInProcess(world))
  })
}

async function createTalk(world: AssertWorld, server: 'built' | 'in-process' = 'in-process', prepareTheme?: (theme: string) => void): Promise<void> {
  await createTalkDirectory(world, { name: 'talk', themeName: 'theme', ...prepareTheme !== undefined && { prepareTheme } })
  useRecordedCaller(world, server)
}

function violationsOf(world: AssertWorld): readonly Violation[] {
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

function lineOf(world: AssertWorld, file: string, text: string): number {
  return readFileSync(talkFile(world, file), 'utf8').split('\n').findIndex(line => line.includes(text)) + 1
}

function detailOf(world: AssertWorld): string {
  return String(structuredOf(world)['detail'])
}

function isSuccess(world: AssertWorld): boolean {
  return resultOf(world)['isError'] !== true
}

// ---- 事前条件 ----

Given(/^Slidev のプロジェクト `\/work\/talk` のテーマは、見出しの文字数の上限を、規則 `text-constraints\/max-chars` で定めている$/, async function (this: AssertWorld) {
  await createTalk(this, 'built')
})

Given(/^`pages\/sales\/long\.md` の見出しは上限を超え、`slides\.md` は存在しないページ `\.\/pages\/none\.md` を参照している$/, function (this: AssertWorld) {
  writePage(this, 'sales/long.md', LONG_HEADING)
  registerPages(this, ['sales/long.md', 'none.md'])
})

Given(/^Slidev のプロジェクト `\/work\/talk` の `slides\.md` に、テーマのすべてのレイアウトのページを `slide_page` で作成して登録している$/, async function (this: AssertWorld) {
  await createTalk(this, 'built')
  const directory = inWork(this, TALK)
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

Given(/^Slidev のプロジェクト `\/work\/talk` のテーマは、規則 `text-constraints\/max-chars` の重大度を `warn` に指定している$/, async function (this: AssertWorld) {
  await createTalk(this, 'in-process', setMaxCharsToWarn)
})

Given(/^`slides\.md` に登録した `pages\/long\.md` の見出しは、文字数の上限を超えている。ほかの違反は無い$/, function (this: AssertWorld) {
  writePage(this, 'long.md', LONG_HEADING)
  registerPages(this, ['long.md'])
})

Given(/^`pages\/long\.md` の見出しは、文字数の上限を超えている$/, function (this: AssertWorld) {
  writePage(this, 'long.md', LONG_HEADING)
})

Given(/^Slidev のプロジェクト `\/work\/talk` のページ `pages\/sales\.md` の frontmatter に、`heading: (売上: 前年比)` と記述している$/, async function (this: AssertWorld, heading: string) {
  await createTalk(this)
  writePage(this, 'sales.md', heading)
})

Given(/^Slidev のプロジェクト `\/work\/talk` の `slides\.md` で、`theme` の次の行に `(title: [^`]+)` と記述している$/, async function (this: AssertWorld, title: string) {
  await createTalk(this)
  placeTitle(this, title, 'after')
})

Given(/^Slidev のプロジェクト `\/work\/talk` の `slides\.md` で、`theme` の前の行に、引用符を閉じずに `(title: [^`]+)` と記述している$/, async function (this: AssertWorld, title: string) {
  await createTalk(this)
  placeTitle(this, title, 'before')
})

Given(/^`slides\.md` で、`theme` の前の行に、引用符を閉じずに `(title: [^`]+)` と記述している$/, function (this: AssertWorld, title: string) {
  placeTitle(this, title, 'before')
})

Given(/^Slidev のプロジェクト `\/work\/talk` の `layouts\/` に、利用者の作成したレイアウトがある$/, async function (this: AssertWorld) {
  await createTalk(this)
  mkdirSync(talkFile(this, 'layouts'), { recursive: true })
  writeFileSync(talkFile(this, 'layouts', 'sales-summary.vue'), '<template><slot /></template>\n')
})

Given(/^Slidev のプロジェクト `\/work\/talk` の `node_modules` に、`slides\.md` の `theme` に指定したテーマは無い$/, async function (this: AssertWorld) {
  await createTalk(this)
  rmSync(talkFile(this, 'node_modules', THEME_PACKAGE))
})

Given(/^Slidev のプロジェクト `\/work\/talk` に、ページ `pages\/sales\.md` がある$/, async function (this: AssertWorld) {
  await createTalk(this)
  writePage(this, 'sales.md', '売上の内訳')
})

Given(/^ディレクトリ `\/work\/none` は存在しない$/, function (this: AssertWorld) {
  assert.equal(existsSync(inWork(this, '/work/none')), false)
  useInProcess(this)
})

// ---- 違反 ----

Then(/^結果の `violations` に、`([^`]+)` の `([^`]+)` の違反が、行番号と内容と一緒に記載される$/, function (this: AssertWorld, file: string, rule: string) {
  const { line, message } = violationOf(this, file, rule)
  assert.ok(line > 0 && message !== '', JSON.stringify({ line, message }))
})

Then(/^結果の `violations` に、`([^`]+)` の `([^`]+)` の違反(?:が|も)記載される$/, function (this: AssertWorld, file: string, rule: string) {
  violationOf(this, file, rule)
})

Then(/^結果はエラーにならず、`violations` に、`([^`]+)` の `([^`]+)` の違反が記載される$/, function (this: AssertWorld, file: string, rule: string) {
  assert.ok(isSuccess(this), JSON.stringify(resultOf(this)))
  violationOf(this, file, rule)
})

Then('その違反に、誤りのある行番号と、値を引用符で囲む案内が記載される', function (this: AssertWorld) {
  const { line, message } = violationOf(this, 'pages/sales.md', VALID_FRONTMATTER)
  assert.deepEqual({ line, quote: /enclose .* in quotes/.test(message) }, { line: lineOf(this, 'pages/sales.md', 'heading:'), quote: true }, message)
})

Then('結果はエラーにならず、`outcome` が `clean`、`violations` が空になる', function (this: AssertWorld) {
  const { outcome, violations } = structuredOf(this)
  assert.deepEqual({ isSuccess: isSuccess(this), outcome, violations }, { isSuccess: true, outcome: 'clean', violations: [] })
})

Then('結果はエラーにならず、`outcome` が `violations` になる', function (this: AssertWorld) {
  assert.deepEqual({ isSuccess: isSuccess(this), outcome: structuredOf(this)['outcome'] }, { isSuccess: true, outcome: 'violations' })
})

Then('結果の `outcome` が `violations` になる', function (this: AssertWorld) {
  assert.equal(structuredOf(this)['outcome'], 'violations')
})

Then('結果の `errorCount` が {int}、`warningCount` が {int} になる', function (this: AssertWorld, errors: number, warnings: number) {
  const { errorCount, warningCount } = structuredOf(this)
  assert.deepEqual({ errorCount, warningCount }, { errorCount: errors, warningCount: warnings })
})

Then(/^`\/work\/talk` のファイルは、呼び出しの前と同じ内容になる$/, function (this: AssertWorld) {
  const saved = before.get(this) ?? new Map<string, string>()
  assert.notEqual(saved.size, 0)
  assert.deepEqual(readFiles(inWork(this, TALK)), saved)
})

// ---- 対処の方法 ----

Then('結果の `detail` に、`slide_create` で作成したディレクトリを指定することが記載される', function (this: AssertWorld) {
  assert.match(detailOf(this), /specify a (?:talk-dir|directory) created by slide_create/)
})

Then('結果の `detail` に、YAML の誤りの内容と、`slides.md` の修正が記載される', function (this: AssertWorld) {
  assert.match(detailOf(this), /quote.*fix the YAML frontmatter of .*slides\.md/is)
})

Then('結果の `detail` に、`slides.md` の修正が記載される', function (this: AssertWorld) {
  assert.match(detailOf(this), /fix the YAML frontmatter of .*slides\.md/)
})

Then('結果の `detail` に、`slide_sync` の呼び出しは記載されない', function (this: AssertWorld) {
  assert.doesNotMatch(detailOf(this), /slide_sync/)
})

Then('結果の `detail` に、`node_modules_only` を指定した `slide_sync` の呼び出しが案内される', function (this: AssertWorld) {
  assert.match(detailOf(this), /call slide_sync .*node_modules_only: true/)
})
