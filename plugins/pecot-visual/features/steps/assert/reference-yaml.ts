/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { assertNotWaited } from './concurrency.js'
import { assertNoticed, ensureTalk, noticeOf, talkOf, useInstalledHook } from './hook-notice.js'
import { invokeTool, isRecord, parseInput, resultOf, structuredOf } from './tool-call.js'

const THEME_PACKAGE = 'slidev-theme-pecotv-test-declared'
const CATEGORY_REQUIRED = 'must have required property \'category\''
const CATEGORY_LINE = /^category:.*$/m
const NOTICE_MAX_BYTES = 3000

// file_validate を呼び出す直前の、テーマの references/ の内容
const before = new WeakMap<AssertWorld, ReadonlyMap<string, string>>()

function inTheme(world: AssertWorld, ...names: readonly string[]): string {
  return path.join(talkOf(world), 'node_modules', THEME_PACKAGE, ...names)
}

function writeText(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
}

function rewrite(file: string, change: (text: string) => string): void {
  const text = readFileSync(file, 'utf8')
  const changed = change(text)
  if (changed === text) throw new Error(`${file} の内容が変わりません`)
  writeFileSync(file, changed)
}

function removeCategory(file: string): void {
  rewrite(file, text => text.replace(CATEGORY_LINE, ''))
}

// 語彙に無い category は、1 つの YAML に違反が 1 件だけになる
function breakCategory(text: string): string {
  return text.replace(CATEGORY_LINE, 'category: \'unknown\'')
}

function writeMany(world: AssertWorld, index: number): void {
  const name = `many-${String(index).padStart(2, '0')}`
  const plain = readFileSync(inTheme(world, 'references', 'plain.yaml'), 'utf8')
  // examples の layout は字下げされているので、行頭の layout だけを変更する
  writeFileSync(inTheme(world, 'references', `${name}.yaml`), breakCategory(plain.replace(/^layout:.*$/m, () => `layout: '${name}'`)))
}

function readReferences(world: AssertWorld): ReadonlyMap<string, string> {
  const directory = inTheme(world, 'references')
  return existsSync(directory) ? new Map(readdirSync(directory).map(name => [name, readFileSync(path.join(directory, name), 'utf8')])) : new Map()
}

/**
YAML を編集してから、フックが file_validate を実行する When を定義する
*/
function whenEdited(edit: string, apply: (world: AssertWorld) => void): void {
  When(`${edit}、フックが次の入力で \`file_validate\` を実行する`, async function (this: AssertWorld, block: string) {
    const talk = await ensureTalk(this)
    apply(this)
    before.set(this, readReferences(this))
    await invokeTool(this, 'file_validate', parseInput(block.replaceAll('<talk-dir>', () => talk).replaceAll('<テーマ>', () => THEME_PACKAGE)))
  })
}

// 通知のうち、ファイルの行の後に続く違反の行
function violationsOf(world: AssertWorld, file: string): string {
  const lines = noticeOf(world).split('\n').map(line => line.trim())
  const start = lines.indexOf(`✗ ${file}`)
  if (start === -1) return ''
  const rest = lines.slice(start + 1)
  const end = rest.findIndex(line => !line.startsWith('['))
  return rest.slice(0, end === -1 ? rest.length : end).join('\n')
}

// ---- 事前条件 ----

Given('テーマの `references\\/cover.yaml` に、スキーマの違反がある', async function (this: AssertWorld) {
  await ensureTalk(this)
  useInstalledHook(this)
  rewrite(inTheme(this, 'references', 'cover.yaml'), breakCategory)
})

Given('テーマの `references\\/` の YAML に、スキーマの違反は無い', async function (this: AssertWorld) {
  await ensureTalk(this)
})

Given('テーマの `pecot-theme.json` は、`layouts.references` に `specs` を指定している', async function (this: AssertWorld) {
  await ensureTalk(this)
  rewrite(inTheme(this, 'pecot-theme.json'), (text) => {
    const declaration: unknown = JSON.parse(text)
    return JSON.stringify({ ...isRecord(declaration) && declaration, layouts: { references: 'specs' } }, undefined, 2)
  })
  renameSync(inTheme(this, 'references'), inTheme(this, 'specs'))
})

Given('テーマの `references\\/` に `_common.yaml` があり、talk-dir の `references\\/` には無い', async function (this: AssertWorld) {
  const talk = await ensureTalk(this)
  const found = [inTheme(this, 'references', '_common.yaml'), path.join(talk, 'references', '_common.yaml')].map(file => existsSync(file))
  assert.deepEqual(found, [true, false])
})

Given('テーマの `layouts.references` に、`data` は指定されていない', async function (this: AssertWorld) {
  await ensureTalk(this)
  const declaration: unknown = JSON.parse(readFileSync(inTheme(this, 'pecot-theme.json'), 'utf8'))
  assert.deepEqual(isRecord(declaration) && declaration['layouts'], { references: 'references' })
})

Given('テーマの `references\\/` に、違反が 1 件ずつある YAML が 99 個ある', async function (this: AssertWorld) {
  await ensureTalk(this)
  for (let index = 0; index < 99; index += 1) writeMany(this, index)
})

// ---- 編集とフック ----

whenEdited('エージェントが、テーマの `references\\/plain.yaml` から必須の項目 `category` を削除し', (world) => {
  removeCategory(inTheme(world, 'references', 'plain.yaml'))
})

whenEdited('エージェントが、引用符を閉じていない行をテーマの `references\\/plain.yaml` に追加し', (world) => {
  rewrite(inTheme(world, 'references', 'plain.yaml'), text => `${text}\nstatus: 'stable\n`)
})

whenEdited('エージェントが、テーマの `specs\\/plain.yaml` から必須の項目 `category` を削除し', (world) => {
  removeCategory(inTheme(world, 'specs', 'plain.yaml'))
})

whenEdited('エージェントが、テーマの `references\\/plain.yaml` の `description` の文を変更し', (world) => {
  rewrite(inTheme(world, 'references', 'plain.yaml'), text => text.replace(/^description:.*$/m, 'description: \'文章だけを配置するレイアウト。\''))
})

whenEdited('エージェントが、talk-dir に、`_common` を参照する正しい `references\\/plain.yaml` を作成し', (world) => {
  const plain = readFileSync(inTheme(world, 'references', 'plain.yaml'), 'utf8')
  assert.match(plain, /^includes:\n {2}- _common$/m)
  writeText(path.join(talkOf(world), 'references', 'plain.yaml'), plain)
})

whenEdited('エージェントが、参照の YAML のスキーマに違反する `data\\/sales.yaml` を talk-dir に作成し', (world) => {
  writeText(path.join(talkOf(world), 'data', 'sales.yaml'), '- month: 1\n  sales: 100\n')
})

whenEdited('エージェントが talk-dir の `references\\/plain.yaml` を編集し', (world) => {
  writeText(path.join(talkOf(world), 'references', 'plain.yaml'), 'layout: \'plain\'\n')
})

whenEdited('エージェントが、違反が 1 件ある 100 個目の YAML `references\\/many-99.yaml` をテーマに作成し', (world) => {
  writeMany(world, 99)
})

// ---- 通知 ----

Then(/^結果の `(?:hookSpecificOutput\.)?additionalContext` に、`plain\.yaml` と、`category` が必須であることが記載される$/, function (this: AssertWorld) {
  assert.ok(violationsOf(this, 'plain.yaml').includes(CATEGORY_REQUIRED), noticeOf(this))
})

Then('編集していない `cover.yaml` の違反も記載される', function (this: AssertWorld) {
  assert.match(violationsOf(this, 'cover.yaml'), /^\[category\/known\] .*: unknown /)
})

Then('`file_validate` は、`references\\/` のどの YAML の内容も変更しない', function (this: AssertWorld) {
  const saved = before.get(this) ?? new Map<string, string>()
  assert.notEqual(saved.size, 0)
  assert.deepEqual(readReferences(this), saved)
})

Then('結果の `additionalContext` に、`references schema violations` と、`plain.yaml` と、`YAML parse error` が記載される', function (this: AssertWorld) {
  assertNoticed(this, ['references schema violations'])
  assert.ok(violationsOf(this, 'plain.yaml').includes('YAML parse error'), noticeOf(this))
})

Then(/^結果の `isError` が `true` にならず、`structuredContent` が `\{\}` になる$/, function (this: AssertWorld) {
  assert.deepEqual({ failed: resultOf(this)['isError'] === true, structured: structuredOf(this) }, { failed: false, structured: {} })
})

Then('結果の `additionalContext` に、`references validation not run`・理由 `theme-unlinked`・`slide_sync` の実行の案内が記載される', function (this: AssertWorld) {
  assertNoticed(this, ['references validation not run', '(reason: theme-unlinked)', 'Relinking node_modules with slide_sync (node_modules_only: true) restores it.'])
})

// 通知は、見出しと空行の後に検証の結果、空行の後に説明と省略した件数の行が続く
Then('結果の `additionalContext` に、3000 バイトに収まる行までの検証の結果が記載される', function (this: AssertWorld) {
  const lines = noticeOf(this).split('\n').map(line => line.replace(/^ {2}/, ''))
  const body = lines.slice(lines.indexOf('') + 1, lines.lastIndexOf(''))
  const size = Buffer.byteLength(body.join('\n'))
  // 結果は、ファイルの行と違反の行の繰り返しなので、次の行は、最後の行の 1 つ前の行と同じ長さになる
  const next = size + 1 + Buffer.byteLength(body.at(-2) ?? '')
  assert.deepEqual({ within: size <= NOTICE_MAX_BYTES, full: next > NOTICE_MAX_BYTES }, { within: true, full: true }, `${String(size)} バイト`)
})

Then('実行中のツールが完了する前に、結果の `additionalContext` に `category` が必須であることが記載される', function (this: AssertWorld) {
  assertNotWaited(this)
  assertNoticed(this, [CATEGORY_REQUIRED])
})
