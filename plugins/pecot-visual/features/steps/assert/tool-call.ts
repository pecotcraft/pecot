/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'

import { defineParameterType, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'

export type ToolCallResult = Readonly<Record<string, unknown>>
export type OnProgress = (progress: { readonly message?: string | undefined }) => void
// onProgress を渡すと、クライアントが progressToken を付けて呼び出す
type CallTool = (name: string, input: Readonly<Record<string, unknown>>, onProgress?: OnProgress) => Promise<ToolCallResult>

const callers = new WeakMap<AssertWorld, CallTool>()
const results = new WeakMap<AssertWorld, ToolCallResult>()
const notices = new WeakMap<AssertWorld, readonly string[]>()
// ツールを呼び出す直前の、作業ディレクトリのファイルの名前
const filesBefore = new WeakMap<AssertWorld, readonly string[]>()

// シナリオに記載するエラーの内容と、ツールが返す kind
const TOOL_ERRORS: ReadonlyMap<string, string> = new Map([
  ['図のファイルが無いこと', 'input-not-found'],
  ['仕様 JSON のファイルが無いこと', 'input-not-found'],
  ['仕様 JSON の構文に誤りがあること', 'invalid-json'],
  ['貼り付けられる画像が無いこと', 'no-valid-images'],
  ['出力先の拡張子が誤っていること', 'invalid-output-extension'],
  ['文章が textlint の規則に違反していること', 'text-violation'],
  ['図の書き出しに失敗したこと', 'export-failed'],
  ['図の参照先のアイコンが無いこと', 'icon-unresolved'],
  ['スキルのファイルが無いこと', 'skill-resource-not-found'],
  ['テーマを参照していないこと', 'theme-none'],
  ['実行時依存をインストールできないこと', 'runtime-install-failed'],
  ['ブラウザをインストールできないこと', 'chromium-install-failed'],
  ['OS のライブラリが不足していること', 'chromium-host-deps-missing'],
  ['パスを変換できないこと', 'invalid-path'],
])

defineParameterType({
  name: 'toolError',
  regexp: TOOL_ERRORS.keys().toArray(),
  transformer: content => TOOL_ERRORS.get(content) ?? '',
})

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
When の step がツールを呼び出す方法を、Given の step が決める
*/
export function useCaller(world: AssertWorld, call: CallTool): void {
  callers.set(world, call)
}

export function recordResult(world: AssertWorld, name: string, result: ToolCallResult): void {
  results.set(world, result)
  world.attach(JSON.stringify(result, undefined, 2), { mediaType: 'application/json', fileName: `${name} の結果` })
}

export function resultOf(world: AssertWorld): ToolCallResult {
  const result = results.get(world)
  if (result === undefined) throw new Error('先に When でツールを呼び出してください')
  return result
}

export function structuredOf(world: AssertWorld): Readonly<Record<string, unknown>> {
  const structured = resultOf(world)['structuredContent']
  if (!isRecord(structured)) throw new Error('structuredContent がありません')
  return structured
}

/**
呼び出しの間に届いた、進捗の通知の文
*/
export function noticesOf(world: AssertWorld): readonly string[] {
  const received = notices.get(world)
  if (received === undefined) throw new Error('先に When で、進捗の通知を指定してツールを呼び出してください')
  return received
}

export function parseInput(block: string): Readonly<Record<string, unknown>> {
  const input: unknown = JSON.parse(block)
  if (!isRecord(input)) throw new TypeError(`入力が JSON のオブジェクトではありません: ${block}`)
  return input
}

/**
Given の step が決めた方法でツールを呼び出す。結果は記録しない
*/
export async function callTool(world: AssertWorld, name: string, input: Readonly<Record<string, unknown>>, onProgress?: OnProgress): Promise<ToolCallResult> {
  const call = callers.get(world)
  if (call === undefined) throw new Error('MCP サーバに接続する Given がありません')
  return await call(name, input, onProgress)
}

function workFiles(world: AssertWorld): readonly string[] {
  return existsSync(world.childCwd) ? readdirSync(world.childCwd, { recursive: true, encoding: 'utf8' }).toSorted((a, b) => a.localeCompare(b)) : []
}

/**
Given の step が決めた方法でツールを呼び出し、結果を記録する
*/
export async function invokeTool(world: AssertWorld, name: string, input: Readonly<Record<string, unknown>>): Promise<void> {
  filesBefore.set(world, workFiles(world))
  recordResult(world, name, await callTool(world, name, input))
}

/**
進捗の通知を受け取りながらツールを呼び出し、結果と通知を記録する
*/
export async function invokeToolWithProgress(world: AssertWorld, name: string, input: Readonly<Record<string, unknown>>): Promise<void> {
  const received: string[] = []
  filesBefore.set(world, workFiles(world))
  recordResult(world, name, await callTool(world, name, input, ({ message = '' }) => {
    received.push(message)
  }))
  notices.set(world, received)
  world.attach(received.join('\n'), { mediaType: 'text/plain', fileName: '進捗の通知' })
}

When(/^エージェントが `([^`]+)` を次の入力で呼び出す$/, async function (this: AssertWorld, name: string, block: string) {
  await invokeTool(this, name, parseInput(block))
})

function assertFailed(world: AssertWorld, kind: string): void {
  assert.deepEqual({ isError: resultOf(world)['isError'], kind: structuredOf(world)['kind'] }, { isError: true, kind })
}

Then(/^結果の `isError` が `true`、`kind` が `([^`]+)` になる$/, function (this: AssertWorld, kind: string) {
  assertFailed(this, kind)
})

Then('{toolError}を伝えるエラーになる', function (this: AssertWorld, kind: string) {
  assertFailed(this, kind)
})

Then('エラーは返らない', function (this: AssertWorld) {
  assert.equal('isError' in resultOf(this), false, JSON.stringify(resultOf(this)))
})

Then(/^(?:変換|書き出し)の結果が、エラーではなく成功になる$/, function (this: AssertWorld) {
  assert.notEqual(resultOf(this)['isError'], true, JSON.stringify(resultOf(this)))
})

Then('ファイルは作成されない', function (this: AssertWorld) {
  assert.deepEqual(workFiles(this), filesBefore.get(this))
})
