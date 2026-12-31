/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { appendToSlides, hypePage, linkPage, salesPage, writeProjectPage } from './deck-errors.js'
import { violationsOf } from './deck-lint.js'
import { inWork, localizeInput, useInProcess } from './in-process-server.js'
import { invokeTool, isRecord, parseInput, resultOf, structuredOf, useCaller } from './tool-call.js'
import { respondGit } from './system-doubles.js'
import { CALL_TIMEOUT_MS, createProjectDirectory, hookInput, postWriteHooks, setMaxCharsToWarn, withServer } from './visual.js'

const THEME_PACKAGE = 'slidev-theme-pecotv-test-declared'
const LONG_HEADING = 'これはとても長い見出しで二十文字を超えてしまう例です'
// 違反の文を 1 つの文字列で書くと、このファイルが文章の規則に違反する
const HYPE = ['ゲーム', 'チェンジャー', 'となる基盤です。'].join('')
const VIOLATION_LINE = /^\s*(?:\d+:\d+ {2}|\S+\.md:\d+:\d+ |\[[^\]]+\] )/
const OMITTED = /^\s*Truncated at \d+ bytes: (\d+) more violations not shown\.$/

const projects = new WeakMap<AssertWorld, string>()
const written = new WeakMap<AssertWorld, Map<string, string>>()

export function projectOf(world: AssertWorld): string {
  const project = projects.get(world)
  if (project === undefined) throw new Error('先に Given で Slidev のプロジェクトを作成してください')
  return project
}

async function placeProject(world: AssertWorld, prepareTheme?: (theme: string) => void): Promise<void> {
  projects.set(world, await createProjectDirectory(world, { name: 'talk', ...prepareTheme !== undefined && { prepareTheme } }))
  useInProcess(world)
}

/**
Slidev のプロジェクトが無ければ作成する
*/
export async function ensureProject(world: AssertWorld): Promise<string> {
  if (!projects.has(world)) await placeProject(world)
  return projectOf(world)
}

/**
build した MCP サーバを、hooks.json のフックに記述された入力で呼び出す
*/
export function useInstalledHook(world: AssertWorld): void {
  useCaller(world, async (name, given) => {
    const input = localizeInput(world, given)
    const hook = postWriteHooks().find(candidate => candidate['tool'] === name)
    if (hook === undefined) throw new Error(`hooks.json の PostToolUse に ${name} のフックがありません`)
    const filled = hookInput(hook['input'], { 'tool_input.file_path': String(input['file_path']), 'cwd': String(input['cwd']) })
    assert.deepEqual(filled, input)
    return await withServer(world, async client => await client.callTool({ name, arguments: filled }, { timeout: CALL_TIMEOUT_MS }))
  })
}

function write(world: AssertWorld, name: string, file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
  const files = written.get(world) ?? new Map<string, string>()
  written.set(world, files.set(name, text))
}

function writePage(world: AssertWorld, name: string, frontmatter: readonly string[]): void {
  write(world, name, path.join(projectOf(world), name), ['---', 'layout: plain', ...frontmatter, '---', ''].join('\n'))
}

/**
Scenario の間だけ、git のリポジトリの外と答える git に差し替える
*/
function replaceGit(world: AssertWorld): void {
  const bin = path.join(world.runDirectory, 'bin')
  mkdirSync(bin, { recursive: true })
  const git = path.join(bin, 'git')
  writeFileSync(git, '#!/bin/sh\necho "fatal: not a git repository" >&2\nexit 128\n')
  chmodSync(git, 0o755)
  const saved = process.env['PATH'] ?? ''
  process.env['PATH'] = `${bin}${path.delimiter}${saved}`
  world.afterScenario.push(() => {
    process.env['PATH'] = saved
    return Promise.resolve()
  })
}

function placeDocuments(world: AssertWorld): void {
  mkdirSync(inWork(world, '/work/docs'), { recursive: true })
  replaceGit(world)
}

async function runFileLint(world: AssertWorld, block: string): Promise<void> {
  const project = projects.get(world)
  await invokeTool(world, 'file_lint', parseInput(project === undefined ? block : block.replaceAll('<Slidev のプロジェクト>', () => project)))
}

/**
ファイルを書いてから、フックが実行するツールを呼び出す When を定義する
*/
function whenEdited(edit: string, apply: (world: AssertWorld) => void): void {
  When(`${edit}、フックが次の入力で \`file_lint\` を実行する`, async function (this: AssertWorld, block: string) {
    apply(this)
    await runFileLint(this, block)
  })
}

/**
Slidev のプロジェクトのファイルを書いてから、フックがそのファイルを検査する When を定義する
*/
function whenProjectFileEdited(edit: string, name: string, apply: (world: AssertWorld) => void): void {
  When(`${edit}、フックが \`${name.replaceAll('/', '\\/')}\` を検査する`, async function (this: AssertWorld) {
    apply(this)
    await invokeTool(this, 'file_lint', { file_path: `/work/talk/${name}`, cwd: '/work/talk' })
  })
}

export function noticeOf(world: AssertWorld): string {
  const output = structuredOf(world)['hookSpecificOutput']
  return isRecord(output) ? String(output['additionalContext']) : ''
}

export function assertNoticed(world: AssertWorld, expected: readonly string[]): void {
  const notice = noticeOf(world)
  assert.deepEqual(expected.filter(text => !notice.includes(text)), [], `通知に記載がありません: ${notice}`)
}

// ---- 事前条件 ----

Given('Slidev のプロジェクトのテーマは、見出しの文字数の上限を、規則 `text-constraints\\/max-chars` で定めている', async function (this: AssertWorld) {
  await placeProject(this)
  useInstalledHook(this)
})

Given('Slidev のプロジェクトのテーマは、規則 `text-constraints\\/max-chars` の重大度を `warn` に指定している', async function (this: AssertWorld) {
  await placeProject(this, setMaxCharsToWarn)
})

Given('Slidev のプロジェクトに `pages\\/none.md` は無い', async function (this: AssertWorld) {
  await placeProject(this)
})

Given('Slidev のプロジェクトのページ `pages\\/clean.md` に、テーマの規則の違反は無い', async function (this: AssertWorld) {
  await placeProject(this)
  writePage(this, 'pages/clean.md', ['heading: 短い見出し'])
})

Given('Slidev のプロジェクトの `node_modules` に、`slides.md` の `theme` に指定したテーマは無い', async function (this: AssertWorld) {
  await placeProject(this)
  rmSync(path.join(projectOf(this), 'node_modules', THEME_PACKAGE))
})

Given('Slidev のプロジェクトのテーマの `plain` のレイアウトに、`unknown_0` から `unknown_79` までの項目は無い', async function (this: AssertWorld) {
  await placeProject(this)
})

Given('作業ディレクトリ `\\/work` は Slidev のプロジェクトではない', function (this: AssertWorld) {
  placeDocuments(this)
  useInProcess(this)
})

// git は実物を使う
Given('git のリポジトリ `\\/work\\/repo` のルートの `.textlintignore` に、`specs\\/**` が記載されている', function (this: AssertWorld) {
  const repository = inWork(this, '/work/repo')
  mkdirSync(repository, { recursive: true })
  const initialized = spawnSync('git', ['init', '-q', repository], { encoding: 'utf8' })
  if (initialized.status !== 0) throw new Error(`git init に失敗しました: ${initialized.stderr}`)
  writeFileSync(path.join(repository, '.textlintignore'), 'specs/**\n')
  useInProcess(this)
})

// drafts のファイルを編集したときだけ、リポジトリのルートを返す
Given('git のリポジトリ `\\/work\\/repo` のルートの `.textlintignore` に、`drafts\\/**` が記載されている', function (this: AssertWorld) {
  const repository = inWork(this, '/work/repo')
  mkdirSync(repository, { recursive: true })
  writeFileSync(path.join(repository, '.textlintignore'), 'drafts/**\n')
  respondGit(this, { [`-C ${path.join(repository, 'drafts')} rev-parse --show-toplevel`]: [{ stdout: `${repository}\n` }] })
  useInstalledHook(this)
})

Given('`\\/work\\/repo\\/drafts\\/memo.md` に、誇張表現がある', function (this: AssertWorld) {
  write(this, '/work/repo/drafts/memo.md', inWork(this, '/work/repo/drafts/memo.md'), `# 見出し\n\n${HYPE}\n`)
})

Given('文書 `\\/work\\/docs\\/clean.md` に、textlint の規則の違反は無い', function (this: AssertWorld) {
  placeDocuments(this)
  write(this, '/work/docs/clean.md', inWork(this, '/work/docs/clean.md'), '# 見出し\n\n処理の流れを説明します。\n')
  useInProcess(this)
})

Given('エージェントが編集した文書 `\\/work\\/docs\\/gone.md` は、すでに削除されている', function (this: AssertWorld) {
  placeDocuments(this)
  useInProcess(this)
})

// ---- 編集とフック ----

whenEdited('エージェントが、見出しの文字数が上限を超えるページ `pages\\/long.md` を作成し', (world) => {
  writePage(world, 'pages/long.md', [`heading: ${LONG_HEADING}`])
})

whenEdited('エージェントが `slides.md` に `src: .\\/pages\\/none.md` を記述し', (world) => {
  const file = inWork(world, '/work/talk/slides.md')
  write(world, 'slides.md', file, `${readFileSync(file, 'utf8')}\n---\nsrc: ./pages/none.md\n---\n`)
})

whenEdited('エージェントが、3 行目に誇張表現のある文書 `\\/work\\/docs\\/note.md` を作成し', (world) => {
  write(world, '/work/docs/note.md', inWork(world, '/work/docs/note.md'), `# 見出し\n\n${HYPE}\n`)
})

whenEdited('エージェントが、誇張表現のある文書 `\\/work\\/docs\\/note.md` を作成し', (world) => {
  placeDocuments(world)
  write(world, '/work/docs/note.md', inWork(world, '/work/docs/note.md'), `# 見出し\n\n${HYPE}\n`)
})

whenEdited('エージェントが、誇張表現のある文書 `\\/work\\/repo\\/specs\\/spec.md` を作成し', (world) => {
  write(world, '/work/repo/specs/spec.md', inWork(world, '/work/repo/specs/spec.md'), `# 見出し\n\n${HYPE}\n`)
})

whenEdited('エージェントが `pages\\/clean.md` を編集し', (world) => {
  writePage(world, 'pages/clean.md', ['heading: 別の見出し'])
})

whenEdited('エージェントが `\\/work\\/docs\\/clean.md` を編集し', (world) => {
  write(world, '/work/docs/clean.md', inWork(world, '/work/docs/clean.md'), '# 見出し\n\n処理の順番を説明します。\n')
})

whenEdited('エージェントが `pages\\/sales.md` の frontmatter に `heading: 売上: 前年比` と記述し', (world) => {
  writeFileSync(inWork(world, '/work/talk/pages/sales.md'), '---\nlayout: plain\nheading: 売上: 前年比\n---\n')
})

whenEdited('エージェントがページ `pages\\/cover.md` を編集し', (world) => {
  writePage(world, 'pages/cover.md', ['heading: 見出し'])
})

whenEdited('エージェントが、この 80 個の項目を記述した `layout: plain` のページ `pages\\/many.md` を作成し', (world) => {
  writePage(world, 'pages/many.md', ['heading: 見出し', ...Array.from({ length: 80 }, (_, index) => `unknown_${String(index)}: x`)])
})

whenEdited('エージェントが、textlint の規則の違反が 1 件ずつある段落を 60 個記述した文書 `\\/work\\/docs\\/many.md` を作成し', (world) => {
  write(world, '/work/docs/many.md', inWork(world, '/work/docs/many.md'), `${Array.from({ length: 60 }, () => HYPE).join('\n\n')}\n`)
})

whenEdited('エージェントが、`plain` のページ `pages\\/sales.md` に項目 `summary` を記述し', (world) => {
  writeProjectPage(world, 'sales.md', ['---', 'layout: plain', 'heading: 売上の内訳', 'summary: 売上の要約', '---'])
})

whenEdited('エージェントが、`cards` が 1 件で `labels` が 2 件の `link` のページ `pages\\/links.md` を作成し', (world) => {
  writeProjectPage(world, 'links.md', linkPage(1, ['仕様', '手順']))
})

whenEdited('エージェントが、`\\/diagrams\\/wide.drawio` を指定した `panel` のページ `pages\\/flow.md` を作成し', (world) => {
  writeProjectPage(world, 'flow.md', ['---', 'layout: panel', 'heading: 処理の流れ', 'mediaContent:', '  xmlSrc: /diagrams/wide.drawio', '---'])
})

whenEdited('エージェントが、本文の 7 行目と発表者ノートの 10 行目に誇張表現がある `pages\\/sales.md` を作成し', (world) => {
  writeProjectPage(world, 'sales.md', hypePage())
})

whenProjectFileEdited('エージェントが、`slides.md` の見出しの後のコードブロックに `src: .\\/pages\\/sample.md` を記述し', 'slides.md', (world) => {
  appendToSlides(world, ['# 登録の例', '', '```yaml', 'src: ./pages/sample.md', '```'])
})

whenProjectFileEdited('エージェントが、`pages\\/sales.md` の発表者ノートの中に `---` の行を記述し', 'pages/sales.md', (world) => {
  writeProjectPage(world, 'sales.md', salesPage('売上の内訳です。', '', '<!--', '前半の説明です。', '', '---', '', '後半の説明です。', '-->'))
})

whenProjectFileEdited('エージェントが、frontmatter の前にテキストがある `pages\\/sales.md` を作成し', 'pages/sales.md', (world) => {
  writeProjectPage(world, 'sales.md', ['前置きの文です。', '', ...salesPage()])
})

When('フックが次の入力で `file_lint` を実行する', async function (this: AssertWorld, block: string) {
  await runFileLint(this, block)
})

// ---- 通知 ----

Then('結果の `hookSpecificOutput.additionalContext` に、`pages\\/long.md` のパスと `text-constraints\\/max-chars` が記載される', function (this: AssertWorld) {
  assertNoticed(this, [path.join(projectOf(this), 'pages', 'long.md'), 'text-constraints/max-chars'])
})

Then(/^結果の `additionalContext` に、`([^`]+)` が記載される$/, function (this: AssertWorld, text: string) {
  assertNoticed(this, [text])
})

Then(/^結果の `additionalContext` に、`([^`]+)` と `([^`]+)` が記載される$/, function (this: AssertWorld, first: string, second: string) {
  assertNoticed(this, [first, second].map(text => (text.startsWith('/work/') ? inWork(this, text) : text)))
})

Then('結果の `additionalContext` に、`slidev-pages-lint\\/valid-frontmatter` と、値を引用符で囲む案内が記載される', function (this: AssertWorld) {
  assertNoticed(this, ['slidev-pages-lint/valid-frontmatter', 'in quotes'])
})

Then('結果の `additionalContext` に、`.\\/pages\\/none.md` が存在しないことが記載される', function (this: AssertWorld) {
  assertNoticed(this, ['file referenced by src: does not exist: ./pages/none.md'])
})

Then('結果の `additionalContext` に、`summary` が `plain` に無いことが記載される', function (this: AssertWorld) {
  assertNoticed(this, ['property not defined in the plain layout: summary'])
})

Then('結果の `additionalContext` に、使用できる項目 `heading` と `body` が記載される', function (this: AssertWorld) {
  assertNoticed(this, ['(allowed: heading, body)'])
})

Then('結果の `additionalContext` に、`labels` の件数 {int} と `cards` の件数 {int} が一致しないことが記載される', function (this: AssertWorld, labels: number, cards: number) {
  assertNoticed(this, [`item counts do not match: labels (${String(labels)} items) and cards (${String(cards)} items)`])
})

Then(/^結果の `additionalContext` に、図の大きさ (\d+×\d+)px と上限 (\d+×\d+)px が記載される$/, function (this: AssertWorld, size: string, limit: string) {
  assertNoticed(this, [`is ${size}px; the limit for panel is ${limit}px`])
})

Then('結果の `additionalContext` に、縮小の割合 {int}% が記載される', function (this: AssertWorld, ratio: number) {
  assertNoticed(this, [`scaled down to ${String(ratio)}%`])
})

Then('結果の `additionalContext` に、本文の {int} 行目の違反が記載される', function (this: AssertWorld, line: number) {
  assertNoticed(this, [`body L${String(line)}: `])
})

Then('結果の `additionalContext` に、発表者ノートの {int} 行目の違反が記載される', function (this: AssertWorld, line: number) {
  assertNoticed(this, [`speaker notes L${String(line)}: `])
})

Then('結果の `additionalContext` に、`eslint not run` と、理由 `theme-unlinked` と、`slide_sync` の実行の案内が記載される', function (this: AssertWorld) {
  assertNoticed(this, ['eslint not run', '(reason: theme-unlinked)', 'call slide_sync with dir: '])
})

Then('結果の `additionalContext` に、`text lint not run` と、文書の読み込みに失敗した理由が記載される', function (this: AssertWorld) {
  assertNoticed(this, ['text lint not run', 'ENOENT'])
})

Then(/^`(pages\/long\.md|\/work\/docs\/note\.md)` の内容は変わらない$/, function (this: AssertWorld, name: string) {
  const file = name.startsWith('/work/') ? inWork(this, name) : path.join(projectOf(this), name)
  assert.equal(readFileSync(file, 'utf8'), written.get(this)?.get(name))
})

Then('結果の `structuredContent` が `\\{}` になる', function (this: AssertWorld) {
  assert.deepEqual(structuredOf(this), {})
})

Then('結果の `isError` が `true` にならない', function (this: AssertWorld) {
  assert.notEqual(resultOf(this)['isError'], true)
})

// ---- 2 つのツールに共通する違反 ----

// slide_lint は violations、file_lint は通知の文で違反を返す
function assertViolated(world: AssertWorld, file: string, expected: readonly string[]): void {
  const notice = noticeOf(world)
  const messages = notice === '' ? violationsOf(world).filter(violation => violation.file === file).map(violation => violation.message) : [notice]
  assert.ok(messages.some(message => expected.every(text => message.includes(text))), `${file} の違反に ${expected.join('・')} の記載がありません: ${JSON.stringify(structuredOf(world))}`)
}

Then('違反が 1 件も返されない', function (this: AssertWorld) {
  assert.notEqual(resultOf(this)['isError'], true, JSON.stringify(resultOf(this)))
  assert.deepEqual({ notice: noticeOf(this), violations: violationsOf(this) }, { notice: '', violations: [] })
})

Then('`pages\\/draft.md` の違反に、`slides.md` に `src:` を追加する案内が記載される', function (this: AssertWorld) {
  assertViolated(this, 'pages/draft.md', ['add a src: entry to slides.md'])
})

Then('`pages\\/sales.md` の違反に、{int} 行目の `----` から別のスライドになることが記載される', function (this: AssertWorld, line: number) {
  assertViolated(this, 'pages/sales.md', [`\`----\` (line ${String(line)}) starts a new slide`])
})

Then('`pages\\/sales.md` の違反に、{int} 行目の `----` を削除する案内が記載される', function (this: AssertWorld, line: number) {
  assertViolated(this, 'pages/sales.md', [`(line ${String(line)})`, 'remove `----`'])
})

Then('`pages\\/sales.md` の違反に、frontmatter の前のテキストが別のスライドになることが記載される', function (this: AssertWorld) {
  assertViolated(this, 'pages/sales.md', ['content before the frontmatter (---) becomes a separate slide'])
})

Then('`pages\\/sales.md` の違反に、frontmatter をファイルの先頭に記述する案内が記載される', function (this: AssertWorld) {
  assertViolated(this, 'pages/sales.md', ['place the frontmatter at the top of the file'])
})

// 通知は、見出しと空行の後に違反、空行の後に説明と省略した件数の行が続く
function violationBody(world: AssertWorld): readonly string[] {
  const lines = noticeOf(world).split('\n').slice(2).map(line => line.replace(/^ {2}/, ''))
  return lines.slice(0, lines.lastIndexOf(''))
}

Then(/^結果の `additionalContext` に、(\d+) バイトに収まる行までの違反が記載される$/, function (this: AssertWorld, limit: string) {
  const body = violationBody(this)
  const size = Buffer.byteLength(body.join('\n'))
  // 違反の行はどれも同じ長さなので、もう 1 行を足すと上限を超える
  const next = size + 1 + Buffer.byteLength(body.at(-1) ?? '')
  assert.deepEqual({ within: size <= Number(limit), full: next > Number(limit) }, { within: true, full: true }, `${String(size)} バイト`)
})

Then(/^最後の行に、省略した違反の件数が記載され、記載された違反の件数との合計が (\d+) になる$/, function (this: AssertWorld, total: string) {
  const omitted = OMITTED.exec(noticeOf(this).split('\n').at(-1) ?? '')?.[1]
  const shown = violationBody(this).filter(line => VIOLATION_LINE.test(line)).length
  assert.equal(shown + Number(omitted), Number(total))
})
