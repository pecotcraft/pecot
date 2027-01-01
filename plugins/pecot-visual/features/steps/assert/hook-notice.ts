/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { hypePage, linkPage, salesPage } from './deck-errors.js'
import { violationsOf } from './deck-lint.js'
import { inWork, localizeInput, useInProcess } from './in-process-server.js'
import { invokeTool, isRecord, resultOf, structuredOf, useCaller } from './tool-call.js'
import { isSystem, respondGit } from './system-doubles.js'
import { CALL_TIMEOUT_MS, createProjectDirectory, hookInput, postWriteHooks, setMaxCharsToWarn, withServer } from './visual.js'

const THEME_PACKAGE = 'slidev-theme-pecotv-test-declared'
const LONG_HEADING = 'これはとても長い見出しで二十文字を超えてしまう例です'
// 違反の文を 1 つの文字列で書くと、このファイルが文章の規則に違反する
const HYPE = ['ゲーム', 'チェンジャー', 'となる基盤です。'].join('')
const VIOLATION_LINE = /^\s*(?:\d+:\d+ {2}|\S+\.md:\d+:\d+ |\[[^\]]+\] )/
const OMITTED = /^\s*Truncated at \d+ bytes: (\d+) more violations not shown\.$/

const SKIPPED: ReadonlyMap<string, string> = new Map([
  ['ページを検査していない', 'eslint not run'],
  ['文書を検査していない', 'text lint not run'],
  ['規約を取得できない', 'layout conventions not provided'],
  ['YAML を検証していない', 'references validation not run'],
])

// エージェントが最後に編集したファイル。text は、編集の直後の内容
interface Edit {
  readonly file: string
  readonly cwd: string
  readonly text: string
}

const projects = new WeakMap<AssertWorld, string>()
const edits = new WeakMap<AssertWorld, Edit>()

function plainPage(heading: string): readonly string[] {
  return ['---', 'layout: plain', `heading: ${heading}`, '---']
}

export function projectOf(world: AssertWorld): string {
  const project = projects.get(world) ?? inWork(world, '/work/talk')
  if (!existsSync(project)) throw new Error('先に Given で Slidev のプロジェクトを作成してください')
  return project
}

async function placeProject(world: AssertWorld, prepareTheme?: (theme: string) => void): Promise<void> {
  projects.set(world, await createProjectDirectory(world, { name: 'talk', ...prepareTheme !== undefined && { prepareTheme } }))
  if (isSystem(world)) useInstalledHook(world)
  else useInProcess(world)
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

function recordEdit(world: AssertWorld, edit: Edit): void {
  mkdirSync(path.dirname(edit.file), { recursive: true })
  writeFileSync(edit.file, edit.text)
  edits.set(world, edit)
}

/**
Slidev のプロジェクトのファイルを書き、フックが検査するファイルとして記録する
*/
export function editProjectFile(world: AssertWorld, name: string, text: string): void {
  const project = projectOf(world)
  recordEdit(world, { file: path.join(project, name), cwd: project, text })
}

/**
Slidev のプロジェクトのページを書き、フックが検査するファイルとして記録する
*/
export function editPage(world: AssertWorld, name: string, lines: readonly string[]): void {
  editProjectFile(world, path.join('pages', name), `${lines.join('\n')}\n`)
}

function appendToSlidesFile(world: AssertWorld, lines: readonly string[]): void {
  const text = readFileSync(path.join(projectOf(world), 'slides.md'), 'utf8')
  editProjectFile(world, 'slides.md', `${text}\n${lines.join('\n')}\n`)
}

function editDocument(world: AssertWorld, name: string, text: string): void {
  recordEdit(world, { file: inWork(world, `/work/docs/${name}`), cwd: inWork(world, '/work'), text })
}

export function editOf(world: AssertWorld): Edit {
  const edit = edits.get(world)
  if (edit === undefined) throw new Error('先に、ファイルを編集する step を実行してください')
  return edit
}

/**
最後に編集したファイルを入力にして、フックのツールを呼び出す
*/
export async function runHook(world: AssertWorld, tool: 'file_brief' | 'file_lint' | 'file_validate'): Promise<void> {
  const { file, cwd } = editOf(world)
  await invokeTool(world, tool, { file_path: file, cwd })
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

// 2 つの Scenario で、.textlintignore に記載するディレクトリの名前
function ignoredDirectory(world: AssertWorld): string {
  return inWork(world, isSystem(world) ? '/work/repo/drafts' : '/work/repo/specs')
}

function writeIgnoredDocument(world: AssertWorld, name: string): void {
  const directory = ignoredDirectory(world)
  recordEdit(world, { file: path.join(directory, name), cwd: directory, text: `# 見出し\n\n${HYPE}\n` })
}

// docs のファイルを編集する Scenario では、作業ディレクトリを git のリポジトリの外にする
function placeDocuments(world: AssertWorld): void {
  if (existsSync(inWork(world, '/work/docs'))) return
  mkdirSync(inWork(world, '/work/docs'), { recursive: true })
  replaceGit(world)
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

Given('Slidev のプロジェクトがある', async function (this: AssertWorld) {
  await ensureProject(this)
})

Given('テーマが、ページの見出しの文字数の上限を定めている', async function (this: AssertWorld) {
  await placeProject(this)
})

Given('テーマが、見出しの文字数の違反の重大度を、エラーではなく警告に指定している', async function (this: AssertWorld) {
  await placeProject(this, setMaxCharsToWarn)
})

Given('Slidev のプロジェクトに、テーマの規則に違反していないページがある', async function (this: AssertWorld) {
  await placeProject(this)
  editPage(this, 'clean.md', plainPage('短い見出し'))
})

Given('Slidev のプロジェクトに、ページがある', async function (this: AssertWorld) {
  await ensureProject(this)
  editPage(this, 'sales.md', plainPage('売上の内訳'))
})

Given('Slidev のプロジェクトに、テーマがインストールされていない', async function (this: AssertWorld) {
  await placeProject(this)
  rmSync(path.join(projectOf(this), 'node_modules', THEME_PACKAGE))
})

Given('作業ディレクトリは、Slidev のプロジェクトではない', function (this: AssertWorld) {
  placeDocuments(this)
  useInProcess(this)
})

Given('Git リポジトリのルートの `.textlintignore` に、文書のディレクトリが記載されている', function (this: AssertWorld) {
  const repository = inWork(this, '/work/repo')
  const ignored = ignoredDirectory(this)
  mkdirSync(repository, { recursive: true })
  writeFileSync(path.join(repository, '.textlintignore'), `${path.basename(ignored)}/**\n`)
  if (isSystem(this)) {
    // 文書のディレクトリで実行したときだけ、リポジトリのルートを返す
    respondGit(this, { [`-C ${ignored} rev-parse --show-toplevel`]: [{ stdout: `${repository}\n` }] })
    useInstalledHook(this)
    return
  }
  const initialized = spawnSync('git', ['init', '-q', repository], { encoding: 'utf8' })
  if (initialized.status !== 0) throw new Error(`git init に失敗しました: ${initialized.stderr}`)
  useInProcess(this)
})

Given('そのディレクトリの文書に、誇張表現がある', function (this: AssertWorld) {
  writeIgnoredDocument(this, 'memo.md')
})

Given('textlint の規則に違反していない文書がある', function (this: AssertWorld) {
  placeDocuments(this)
  editDocument(this, 'clean.md', '# 見出し\n\n処理の流れを説明します。\n')
  useInProcess(this)
})

Given('エージェントが編集した文書は、すでに削除されている', function (this: AssertWorld) {
  placeDocuments(this)
  editDocument(this, 'gone.md', '# 見出し\n')
  rmSync(editOf(this).file)
  useInProcess(this)
})

// ---- 編集 ----

When('エージェントが、見出しの文字数が上限を超えるページを作成する', function (this: AssertWorld) {
  editPage(this, 'long.md', plainPage(LONG_HEADING))
})

When('エージェントが、`slides.md` に、`pages\\/none.md` の登録を記述する', function (this: AssertWorld) {
  appendToSlidesFile(this, ['---', 'src: ./pages/none.md', '---'])
})

When('エージェントが、ページの見出しに、コロンと空白を引用符なしで記述する', function (this: AssertWorld) {
  editPage(this, 'sales.md', plainPage('売上: 前年比'))
})

When('エージェントが、ページを編集する', function (this: AssertWorld) {
  editPage(this, 'cover.md', plainPage('見出し'))
})

When('エージェントが、そのページの見出しを編集する', function (this: AssertWorld) {
  editPage(this, 'clean.md', plainPage('別の見出し'))
})

When('エージェントが、レイアウトに無い項目を {int} 個記述したページを作成する', function (this: AssertWorld, count: number) {
  const unknown = Array.from({ length: count }, (_, index) => `unknown_${String(index)}: x`)
  editPage(this, 'many.md', ['---', 'layout: plain', 'heading: 見出し', ...unknown, '---'])
})

When('エージェントが、そのディレクトリに、誇張表現のある文書を作成する', function (this: AssertWorld) {
  writeIgnoredDocument(this, 'spec.md')
})

When(/^エージェントが、(?:3 行目に)?誇張表現のある文書を作成する$/, function (this: AssertWorld) {
  placeDocuments(this)
  editDocument(this, 'note.md', `# 見出し\n\n${HYPE}\n`)
})

When('エージェントが、その文書を編集する', function (this: AssertWorld) {
  editDocument(this, 'clean.md', '# 見出し\n\n処理の順番を説明します。\n')
})

When('エージェントが、誇張表現のある段落を {int} 個記述した文書を作成する', function (this: AssertWorld, count: number) {
  editDocument(this, 'many.md', `${Array.from({ length: count }, () => HYPE).join('\n\n')}\n`)
})

When('エージェントが、`plain` のページに、項目 `summary` を記述する', function (this: AssertWorld) {
  editPage(this, 'sales.md', ['---', 'layout: plain', 'heading: 売上の内訳', 'summary: 売上の要約', '---'])
})

When('エージェントが、`cards` が 1 件で `labels` が 2 件の `link` のページを作成する', function (this: AssertWorld) {
  editPage(this, 'links.md', linkPage(1, ['仕様', '手順']))
})

When('エージェントが、その図を指定した `panel` のページを作成する', function (this: AssertWorld) {
  editPage(this, 'flow.md', ['---', 'layout: panel', 'heading: 処理の流れ', 'mediaContent:', '  xmlSrc: /diagrams/wide.drawio', '---'])
})

When('エージェントが、本文の 7 行目と発表者ノートの 10 行目に誇張表現があるページを作成する', function (this: AssertWorld) {
  editPage(this, 'sales.md', hypePage())
})

When('エージェントが、`slides.md` の見出しの後のコードブロックに `src: .\\/pages\\/sample.md` を記述する', function (this: AssertWorld) {
  appendToSlidesFile(this, ['# 登録の例', '', '```yaml', 'src: ./pages/sample.md', '```'])
})

When('エージェントが、`pages\\/sales.md` の発表者ノートの中に `---` の行を記述する', function (this: AssertWorld) {
  editPage(this, 'sales.md', salesPage('売上の内訳です。', '', '<!--', '前半の説明です。', '', '---', '', '後半の説明です。', '-->'))
})

When('エージェントが、frontmatter の前にテキストがある `pages\\/sales.md` を作成する', function (this: AssertWorld) {
  editPage(this, 'sales.md', ['前置きの文です。', '', ...salesPage()])
})

// ---- フック ----

When(/^フックが、(?:ページ|文書|`slides\.md` )を検査する$/, async function (this: AssertWorld) {
  await runHook(this, 'file_lint')
})

// ---- 通知 ----

Then('エージェントに何も通知されない', function (this: AssertWorld) {
  assert.deepEqual({ failed: resultOf(this)['isError'] === true, structured: structuredOf(this) }, { failed: false, structured: {} })
})

Then('見出しの文字数の違反が、ページのパスと一緒に、エージェントに通知される', function (this: AssertWorld) {
  assertNoticed(this, [editOf(this).file, 'text-constraints/max-chars'])
})

Then('登録したページのファイルの不在が、エージェントに通知される', function (this: AssertWorld) {
  assertNoticed(this, ['slidev-pages-lint/no-missing-page', 'file referenced by src: does not exist: ./pages/none.md'])
})

Then('フロントマターの構文の違反が、エージェントに通知される', function (this: AssertWorld) {
  assertNoticed(this, ['slidev-pages-lint/valid-frontmatter'])
})

Then('値を引用符で囲む修正が案内される', function (this: AssertWorld) {
  assertNoticed(this, ['in quotes'])
})

Then('{int} 行目の誇張表現の違反が、文書のパスと一緒に、エージェントに通知される', function (this: AssertWorld, line: number) {
  assertNoticed(this, [`${editOf(this).file}:${String(line)}:1`, 'no-ai-hype-expressions'])
})

Then('`summary` が `plain` に無いことが、エージェントに通知される', function (this: AssertWorld) {
  assertNoticed(this, ['property not defined in the plain layout: summary'])
})

Then('使用できる項目の `heading` と `body` が、エージェントに通知される', function (this: AssertWorld) {
  assertNoticed(this, ['(allowed: heading, body)'])
})

Then('`labels` の件数 {int} と `cards` の件数 {int} の不一致が、エージェントに通知される', function (this: AssertWorld, labels: number, cards: number) {
  assertNoticed(this, [`item counts do not match: labels (${String(labels)} items) and cards (${String(cards)} items)`])
})

Then(/^図の大きさ (\d+×\d+)px と上限 (\d+×\d+)px が、エージェントに通知される$/, function (this: AssertWorld, size: string, limit: string) {
  assertNoticed(this, [`is ${size}px; the limit for panel is ${limit}px`])
})

Then('縮小の割合 {int}% が、エージェントに通知される', function (this: AssertWorld, ratio: number) {
  assertNoticed(this, [`scaled down to ${String(ratio)}%`])
})

Then('本文の {int} 行目の違反が、エージェントに通知される', function (this: AssertWorld, line: number) {
  assertNoticed(this, [`body L${String(line)}: `])
})

Then('発表者ノートの {int} 行目の違反が、エージェントに通知される', function (this: AssertWorld, line: number) {
  assertNoticed(this, [`speaker notes L${String(line)}: `])
})

Then(/^(ページを検査していない|文書を検査していない|規約を取得できない|YAML を検証していない)ことが、エージェントに通知される$/, function (this: AssertWorld, skipped: string) {
  assertNoticed(this, [SKIPPED.get(skipped) ?? skipped])
})

Then('テーマがインストールされていないことが、理由として通知される', function (this: AssertWorld) {
  assertNoticed(this, ['(reason: theme-unlinked)'])
})

Then('Slidev のプロジェクトの同期が、エージェントに案内される', function (this: AssertWorld) {
  assertNoticed(this, ['call slide_sync with dir: '])
})

Then('文書の読み込みの失敗が、理由として通知される', function (this: AssertWorld) {
  assertNoticed(this, ['ENOENT'])
})

Then(/^(?:ページ|文書)の内容は変わらない$/, function (this: AssertWorld) {
  const { file, text } = editOf(this)
  assert.equal(readFileSync(file, 'utf8'), text)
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

Then(/^`pages\/sales\.md` の違反に、(\d+) 行目の `(-+)` を削除する案内が記載される$/, function (this: AssertWorld, line: string, separator: string) {
  assertViolated(this, 'pages/sales.md', [`(line ${line})`, `remove \`${separator}\``])
})

Then('`pages\\/links.md` の違反に、`clicks: {int}` が必要なことが記載される', function (this: AssertWorld, clicks: number) {
  assertViolated(this, 'pages/links.md', [`require clicks: ${String(clicks)};`])
})

Then('`pages\\/flow.md` の違反に、図形 `none` が図に無いことが記載される', function (this: AssertWorld) {
  assertViolated(this, 'pages/flow.md', ['cell not found in the diagram: none'])
})

Then('`pages\\/long.md` の違反に、`heading` の文字数 {int} と上限 {int} が記載される', function (this: AssertWorld, count: number, limit: number) {
  assertViolated(this, 'pages/long.md', [`heading: ${String(count)} chars (max: ${String(limit)})`])
})

Then('`pages\\/links.md` の違反に、`cards` の件数 {int} と上限 {int} が記載される', function (this: AssertWorld, count: number, limit: number) {
  assertViolated(this, 'pages/links.md', [`cards: ${String(count)} array items (max: ${String(limit)})`])
})

Then('`pages\\/sales.md` の違反に、項目の名前 `body` が記載される', function (this: AssertWorld) {
  assertViolated(this, 'pages/sales.md', ['body: '])
})

Then('その項目の違反に、具体的な変化を説明する案内が記載される', function (this: AssertWorld) {
  assertViolated(this, 'pages/sales.md', ['body: ', '具体的な変化を説明する'])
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

Then('{int} バイトに収まる行までの違反が、エージェントに通知される', function (this: AssertWorld, limit: number) {
  const body = violationBody(this)
  const size = Buffer.byteLength(body.join('\n'))
  // 違反の行はどれも同じ長さなので、もう 1 行を足すと上限を超える
  const next = size + 1 + Buffer.byteLength(body.at(-1) ?? '')
  assert.deepEqual({ within: size <= limit, full: next > limit }, { within: true, full: true }, `${String(size)} バイト`)
})

function omittedOf(world: AssertWorld): string | undefined {
  return OMITTED.exec(noticeOf(world).split('\n').at(-1) ?? '')?.[1]
}

Then('通知の最後の行に、省略した違反の件数が記載される', function (this: AssertWorld) {
  assert.notEqual(omittedOf(this), undefined, noticeOf(this))
})

Then('通知した違反と省略した違反の合計が、{int} 件になる', function (this: AssertWorld, total: number) {
  const shown = violationBody(this).filter(line => VIOLATION_LINE.test(line)).length
  assert.equal(shown + Number(omittedOf(this)), total)
})
