/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'

import { defineParameterType, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'

export type ToolCallResult = Readonly<Record<string, unknown>>
export type OnProgress = (progress: { readonly message?: string | undefined }) => void
// onProgress を渡すと、クライアントが progressToken を付けて呼び出す
type CallTool = (name: string, input: Readonly<Record<string, unknown>>, onProgress?: OnProgress) => Promise<ToolCallResult>

const callers = new WeakMap<AssertWorld, CallTool>()
const results = new WeakMap<AssertWorld, ToolCallResult>()
const calledTools = new WeakMap<AssertWorld, string>()
const notices = new WeakMap<AssertWorld, readonly string[]>()
// ツールを呼び出す直前の、作業ディレクトリのファイルの名前
const filesBefore = new WeakMap<AssertWorld, readonly string[]>()

// ツールで異なる値は、ツールの名前ごとに記載する
export type PerTool<T> = Readonly<Record<string, T>> & { readonly default: T }

// シナリオに記載するエラーの内容と、ツールが返す kind
const TOOL_ERRORS: ReadonlyMap<string, PerTool<string>> = new Map<string, PerTool<string>>([
  ['図のファイルが無いこと', { default: 'input-not-found' }],
  ['仕様 JSON のファイルが無いこと', { default: 'input-not-found' }],
  ['仕様 JSON の構文に誤りがあること', { default: 'invalid-json' }],
  ['貼り付けられる画像が無いこと', { default: 'no-valid-images' }],
  ['出力先の拡張子が誤っていること', { default: 'invalid-output-extension' }],
  ['文章が textlint の規則に違反していること', { default: 'text-violation' }],
  ['図の書き出しに失敗したこと', { default: 'export-failed' }],
  ['図の参照先のアイコンが無いこと', { default: 'icon-unresolved' }],
  ['スキルのファイルが無いこと', { default: 'skill-resource-not-found' }],
  ['テーマを参照していないこと', { default: 'theme-none' }],
  ['実行時依存をインストールできないこと', { default: 'runtime-install-failed' }],
  ['ブラウザをインストールできないこと', { default: 'chromium-install-failed' }],
  ['OS のライブラリが不足していること', { default: 'chromium-host-deps-missing' }],
  ['パスを変換できないこと', { default: 'invalid-path' }],
  ['ディレクトリが存在しないこと', { default: 'dir-not-found', slide_dev: 'project-not-found' }],
  ['slides.md が無いこと', { default: 'not-slidev-project', slide_dev: 'slides-md-not-found', slide_convert: 'project-not-found' }],
  ['slides.md のテーマの指定を読み取れないこと', { default: 'theme-unreadable' }],
  ['テーマを読み込めないこと', { default: 'theme-unlinked' }],
  ['テーマの指定の形式に対応していないこと', { default: 'theme-unsupported-spec' }],
  ['テーマの宣言に誤りがあること', { default: 'theme-invalid-shape' }],
  ['レイアウトの仕様に誤りがあること', { default: 'invalid-reference' }],
  ['共通の仕様が無いこと', { default: 'broken-reference' }],
  ['タグの指定が無いこと', { default: 'theme-tag-required' }],
  ['指定したタグが無いこと', { default: 'theme-tag' }],
  ['テーマの依存をインストールできないこと', { default: 'theme-install' }],
  ['指定したディレクトリがテーマではないこと', { default: 'theme-unknown' }],
  ['テーマのリポジトリに接続できないこと', { default: 'theme-connection' }],
  ['テーマのリポジトリの認証に失敗したこと', { default: 'theme-auth' }],
  ['作成先が既に存在すること', { default: 'dest-exists' }],
  ['テーマが作成先の中にあること', { default: 'invalid-option' }],
  ['作成先に書き込めないこと', { default: 'copy-failed' }],
  ['ページが既に存在すること', { default: 'file-exists' }],
  ['レイアウトが存在しないこと', { default: 'unknown-layout' }],
  ['ファイル名が数字で始まること', { default: 'numeric-filename-prefix' }],
  ['ファイル名にパスの区切りがあること', { default: 'invalid-file-name' }],
  ['ポートが使用中であること', { default: 'dev-server-port-in-use' }],
  ['Slidev が異常終了したこと', { default: 'dev-server-exited' }],
  ['プレビューが応答しないこと', { default: 'dev-server-timeout' }],
  ['スライドのビルドに失敗したこと', { default: 'slidev-build-failed' }],
  ['出力先に書き込めないこと', { default: 'merge-failed' }],
])

defineParameterType({
  name: 'toolError',
  regexp: TOOL_ERRORS.keys().toArray(),
  transformer: (content: string) => {
    const kinds = TOOL_ERRORS.get(content)
    if (kinds === undefined) throw new Error(`step 定義に、このエラーの内容がありません: ${content}`)
    return kinds
  },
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
  calledTools.set(world, name)
  world.attach(JSON.stringify(result, undefined, 2), { mediaType: 'application/json', fileName: `${name} の結果` })
}

export function resultOf(world: AssertWorld): ToolCallResult {
  const result = results.get(world)
  if (result === undefined) throw new Error('先に When でツールを呼び出してください')
  return result
}

/**
最後に結果を記録したツールの名前
*/
function toolOf(world: AssertWorld): string {
  const name = calledTools.get(world)
  if (name === undefined) throw new Error('先に When でツールを呼び出してください')
  return name
}

export function forTool<T>(world: AssertWorld, values: PerTool<T>): T {
  return new Map(Object.entries(values)).get(toolOf(world)) ?? values.default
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

Then('{toolError}を伝えるエラーになる', function (this: AssertWorld, kinds: PerTool<string>) {
  const { isError } = resultOf(this)
  assert.deepEqual({ isError, kind: structuredOf(this)['kind'] }, { isError: true, kind: forTool(this, kinds) }, JSON.stringify(structuredOf(this)))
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
