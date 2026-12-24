/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { occupiedOf, occupy } from './external-interface.js'
import { connectInProcess } from './in-process-server.js'
import { isRecord, parseInput, recordResult, resultOf, structuredOf, type ToolCallResult } from './tool-call.js'
import { CALL_TIMEOUT_MS, createTalkDirectory, hookInput, postWriteHooks, withServer } from './visual.js'

const THEME_PACKAGE = 'slidev-theme-pecotv-test-declared'
const CONTEXT_MAX_BYTES = 3500
const QUEUE_TIMEOUT_MS = 10_000

const LEGACY_PANEL_SECTIONS = [
  'status: \'deprecated\'',
  'best_practices:\n  - \'新しい資料では選ばない\'',
  'anti_patterns:\n  - \'候補に数える\'',
]
const PLAIN_SECTIONS = [
  'best_practices:\n  - \'1 枚で伝える内容を 1 つに絞る\'',
  'anti_patterns:\n  - \'見出しに文章を書く\'',
]
const FLAT_PRACTICES = 'best_practices:\n- \'1 枚で伝える内容を 1 つに絞る\'\n# 図の決まり\n- \'図に番号を付ける\''
const FLAT_ANTI_PATTERNS = 'anti_patterns:\n- \'見出しに文章を書く\''
const FLAT_COMMENT = '# 避ける書き方'
const MEMO_PRACTICES = 'best_practices:\n  - \'要点を 3 つまでにする\''
const MEMO_ANTI_PATTERNS = 'anti_patterns:\n  - \'本文を貼り付ける\''
const LONG_PRACTICES = ['best_practices:', ...Array.from({ length: 100 }, (_, index) => `  - '長い規約の項目 ${String(index + 1)} は、上限を超える量の確認に使う'`)]

type CallFileBrief = (input: Readonly<Record<string, unknown>>) => Promise<ToolCallResult>

interface BriefState {
  readonly talkDirectory: string
  call: CallFileBrief
  // file_brief を呼び出す直前の、ページと参照の YAML の内容
  before: ReadonlyMap<string, string>
}

const states = new WeakMap<AssertWorld, BriefState>()

function stateOf(world: AssertWorld): BriefState {
  const state = states.get(world)
  if (state === undefined) throw new Error('先に Given で talk-dir を作成してください')
  return state
}

async function prepareTalk(world: AssertWorld): Promise<BriefState> {
  const existing = states.get(world)
  if (existing !== undefined) return existing
  const talkDirectory = await createTalkDirectory(world)
  const state: BriefState = {
    talkDirectory,
    call: async (input) => {
      const client = await connectInProcess(world)
      return await client.callTool({ name: 'file_brief', arguments: { ...input } })
    },
    before: new Map(),
  }
  states.set(world, state)
  return state
}

function themeReference(state: BriefState, layout: string): string {
  return path.join(state.talkDirectory, 'node_modules', THEME_PACKAGE, 'references', `${layout}.yaml`)
}

function talkReference(state: BriefState, layout: string): string {
  return path.join(state.talkDirectory, 'references', `${layout}.yaml`)
}

function writeText(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
}

function writePage(state: BriefState, page: string, layout?: string): void {
  writeText(path.join(state.talkDirectory, page), ['---', ...(layout === undefined ? [] : [`layout: ${layout}`]), 'heading: 見出し', '---', ''].join('\n'))
}

function localize(state: BriefState, block: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(parseInput(block)).map(([key, value]) => [key, String(value).replace('<talk-dir>', () => state.talkDirectory)]))
}

function contextOf(world: AssertWorld): string {
  const output = structuredOf(world)['hookSpecificOutput']
  const context = isRecord(output) ? output['additionalContext'] : undefined
  if (typeof context !== 'string') throw new TypeError(`additionalContext がありません: ${JSON.stringify(resultOf(world))}`)
  return context
}

// 1 件目が YAML のパス、2 件目からが規約の節
function blocksOf(world: AssertWorld): readonly string[] {
  return contextOf(world).split('\n\n', 10)
}

function linesOf(text: string): readonly string[] {
  return text.split('\n', 1000)
}

function longText(yaml: string): string {
  return brief(yaml, [LONG_PRACTICES.join('\n')])
}

function brief(yaml: string, sections: readonly string[]): string {
  return [`${yaml}:`, ...sections].join('\n\n')
}

// ---- 規約の節を返す ----

// build したサーバを、hooks.json の file_brief のフックに記述されたツールの名前と入力で呼び出す
async function runInstalledHook(world: AssertWorld, input: Readonly<Record<string, unknown>>): Promise<ToolCallResult> {
  const hooks = postWriteHooks().filter(hook => hook['tool'] === 'file_brief')
  const [hook] = hooks
  if (hook === undefined || hooks.length !== 1) throw new Error(`hooks.json の file_brief のフックが 1 件ではありません（${String(hooks.length)} 件）`)
  const rendered = hookInput(hook['input'], { 'tool_input.file_path': String(input['file_path']), 'cwd': String(input['cwd']) })
  assert.deepEqual(rendered, input)
  return await withServer(world, async client => await client.callTool({ name: String(hook['tool']), arguments: rendered }, { timeout: CALL_TIMEOUT_MS }))
}

function requireKeys(yaml: string, keys: readonly string[]): void {
  const source = readFileSync(yaml, 'utf8')
  const missing = keys.filter(key => !source.includes(`\n${key}:`))
  if (missing.length > 0) throw new Error(`${yaml} に ${missing.join('・')} の節がありません`)
}

Given('テーマの `legacy-panel` の参照の YAML に、規約の節の `status`・`best_practices`・`anti_patterns` が記述されている', async function (this: AssertWorld) {
  const state = await prepareTalk(this)
  state.call = async input => await runInstalledHook(this, input)
  requireKeys(themeReference(state, 'legacy-panel'), ['status', 'best_practices', 'anti_patterns'])
})

Given('同じ YAML に、規約ではない節の `props` と `examples` も記述されている', function (this: AssertWorld) {
  requireKeys(themeReference(stateOf(this), 'legacy-panel'), ['props', 'examples'])
})

Given(/^talk-dir の `references\/flat\.yaml` の `best_practices` に、字下げの無い箇条書きの項目が 2 つあり、項目の間に行頭からのコメントがある$/, async function (this: AssertWorld) {
  writeText(talkReference(await prepareTalk(this), 'flat'), `layout: 'flat'\n${FLAT_PRACTICES}\n`)
})

Given('`best_practices` の後ろに、行頭からのコメントと、`anti_patterns` の節が続く', function (this: AssertWorld) {
  appendFileSync(talkReference(stateOf(this), 'flat'), `\n${FLAT_COMMENT}\n${FLAT_ANTI_PATTERNS}\n`)
})

Given(/^talk-dir の `references\/memo\.yaml` に、規約の節は `best_practices` だけが記述されている$/, async function (this: AssertWorld) {
  writeText(talkReference(await prepareTalk(this), 'memo'), `layout: 'memo'\n\n${MEMO_PRACTICES}\n`)
})

Given(/^`layout: memo` のページ `pages\/memo\.md` の編集で、`file_brief` が 1 回実行されている$/, async function (this: AssertWorld) {
  const state = stateOf(this)
  writePage(state, 'pages/memo.md', 'memo')
  recordResult(this, '1 回目の file_brief', await state.call({ file_path: path.join(state.talkDirectory, 'pages/memo.md'), cwd: state.talkDirectory }))
  if (contextOf(this) !== brief(talkReference(state, 'memo'), [MEMO_PRACTICES])) throw new Error(`1 回目の結果が best_practices だけではありません: ${contextOf(this)}`)
})

Given(/^その後に、MCP サーバを再起動せずに、`references\/memo\.yaml` に `anti_patterns` の節が追加されている$/, function (this: AssertWorld) {
  appendFileSync(talkReference(stateOf(this), 'memo'), `\n${MEMO_ANTI_PATTERNS}\n`)
})

Given(/^talk-dir の `references\/long\.yaml` の `best_practices` に、合計で 3500 バイトを超える項目が記述されている$/, async function (this: AssertWorld) {
  const section = LONG_PRACTICES.join('\n')
  if (Buffer.byteLength(section) <= CONTEXT_MAX_BYTES) throw new Error('項目の合計が 3500 バイトを超えていません')
  writeText(talkReference(await prepareTalk(this), 'long'), `layout: 'long'\n\n${section}\n`)
})

// ---- 規約の無いファイル ----

Given('talk-dir に `slides.md` がある', async function (this: AssertWorld) {
  const { talkDirectory } = await prepareTalk(this)
  if (!existsSync(path.join(talkDirectory, 'slides.md'))) throw new Error('talk-dir に slides.md がありません')
})

Given(/^talk-dir のページ `pages\/no-layout\.md` のフロントマターに `layout` が無い$/, async function (this: AssertWorld) {
  writePage(await prepareTalk(this), 'pages/no-layout.md')
})

Given('テーマと talk-dir のどちらにも、`no-such-layout.yaml` は無い', function (this: AssertWorld) {
  const state = stateOf(this)
  const found = [themeReference(state, 'no-such-layout'), talkReference(state, 'no-such-layout')].filter(file => existsSync(file))
  if (found.length > 0) throw new Error(`参照の YAML があります: ${found.join('・')}`)
})

Given('talk-dir の `node_modules` に、`slides.md` の `theme` に指定したテーマは無い', async function (this: AssertWorld) {
  const { talkDirectory } = await prepareTalk(this)
  rmSync(path.join(talkDirectory, 'node_modules', THEME_PACKAGE))
})

Given(/^talk-dir に `layout: ([\w-]+)` のページ `(pages\/[\w-]+\.md)` がある$/, async function (this: AssertWorld, layout: string, page: string) {
  writePage(await prepareTalk(this), page, layout)
})

// ---- 実行中のツールを待たない ----

Given('同じ MCP サーバで、ほかのツールが実行中で、まだ完了していない', async function (this: AssertWorld) {
  await occupy(this, [])
  const { client, release, occupying } = occupiedOf(this)
  const state = await prepareTalk(this)
  // 待たされたときは、ツールの完了を待ち続けずにタイムアウトで失敗する
  state.call = async (input) => {
    try {
      return await client.callTool({ name: 'file_brief', arguments: { ...input } }, { timeout: QUEUE_TIMEOUT_MS })
    }
    finally {
      release()
      await occupying
    }
  }
})

// ---- 編集とフックの実行 ----

When(/^エージェントが (.*)`([\w/-]+\.md)` を(作成|編集|もう一度編集)し、フックが次の入力で `file_brief` を実行する$/, async function (this: AssertWorld, page: string, file: string, action: string, block: string) {
  const state = stateOf(this)
  const layout = /layout: ([\w-]+)/.exec(page)?.[1]
  const edited = path.join(state.talkDirectory, file)
  if (action === '作成') writePage(state, file, layout)
  else appendFileSync(edited, '\n追記した本文です。\n')
  const watched = [edited, ...(layout === undefined ? [] : [themeReference(state, layout), talkReference(state, layout)])].filter(candidate => existsSync(candidate))
  state.before = new Map(watched.map(candidate => [candidate, readFileSync(candidate, 'utf8')]))
  recordResult(this, 'file_brief', await state.call(localize(state, block)))
})

Then('結果の `hookSpecificOutput.additionalContext` に、参照の YAML のパスが記載される', function (this: AssertWorld) {
  assert.equal(linesOf(contextOf(this))[0], `${themeReference(stateOf(this), 'legacy-panel')}:`)
})

Then('`status`・`best_practices`・`anti_patterns` の節が、YAML の記述と同じ文字列で記載される', function (this: AssertWorld) {
  assert.deepEqual(blocksOf(this).slice(1), LEGACY_PANEL_SECTIONS)
})

Then('`props` と `examples` の節は記載されない', function (this: AssertWorld) {
  assert.doesNotMatch(contextOf(this), /^(?:props|examples):/m)
})

Then('ページと参照の YAML の内容は変わらない', function (this: AssertWorld) {
  const { before } = stateOf(this)
  const after = new Map(before.keys().map(file => [file, readFileSync(file, 'utf8')]))
  assert.deepEqual(after, before)
})

Then('結果の `additionalContext` に、`best_practices` の 2 つの項目とその間のコメントが、YAML の記述と同じ文字列で記載される', function (this: AssertWorld) {
  assert.equal(blocksOf(this)[1], FLAT_PRACTICES)
})

Then('`anti_patterns` の節も記載され、その直前のコメントは記載されない', function (this: AssertWorld) {
  assert.deepEqual({ section: blocksOf(this)[2], comment: contextOf(this).includes(FLAT_COMMENT) }, { section: FLAT_ANTI_PATTERNS, comment: false })
})

Then('結果の `additionalContext` に、`best_practices` と `anti_patterns` の両方の節が記載される', function (this: AssertWorld) {
  const yaml = talkReference(stateOf(this), 'memo')
  assert.equal(contextOf(this), brief(yaml, [MEMO_PRACTICES, MEMO_ANTI_PATTERNS]))
})

// 上限に収まる行を、実装とは別に、全文の先頭からの行の合計で求める
function expectedLongBody(yaml: string): readonly string[] {
  const lines = linesOf(longText(yaml))
  return lines.filter((_, index) => Buffer.byteLength(lines.slice(0, index + 1).join('\n')) <= CONTEXT_MAX_BYTES)
}

Then('結果の `additionalContext` に、参照の YAML のパスと、3500 バイトに収まる行までが、YAML の記述と同じ文字列で記載される', function (this: AssertWorld) {
  const yaml = talkReference(stateOf(this), 'long')
  assert.deepEqual(linesOf(contextOf(this)).slice(0, -1), expectedLongBody(yaml))
})

Then('`additionalContext` の最後の行に、省略した行数が記載される', function (this: AssertWorld) {
  const yaml = talkReference(stateOf(this), 'long')
  const omitted = linesOf(longText(yaml)).length - expectedLongBody(yaml).length
  assert.equal(linesOf(contextOf(this)).at(-1), `Truncated at 3500 bytes: ${String(omitted)} more lines not shown.`)
})

Then(/^結果の `isError` が `true` にならず、`structuredContent` が `\{\}` になる$/, function (this: AssertWorld) {
  assert.deepEqual({ failed: resultOf(this)['isError'] === true, structured: structuredOf(this) }, { failed: false, structured: {} })
})

Then('実行中のツールが完了する前に、結果の `additionalContext` に `plain` の規約の節が記載される', function (this: AssertWorld) {
  const yaml = themeReference(stateOf(this), 'plain')
  assert.equal(contextOf(this), brief(yaml, PLAIN_SECTIONS))
})
