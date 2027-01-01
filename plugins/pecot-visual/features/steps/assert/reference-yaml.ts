/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { assertNoticed, editOf, editProjectFile, ensureProject, noticeOf, projectOf, runHook } from './hook-notice.js'
import { isRecord } from './tool-call.js'

const THEME_PACKAGE = 'slidev-theme-pecotv-test-declared'
const CATEGORY_REQUIRED = 'must have required property \'category\''
const CATEGORY_LINE = /^category:.*$/m
const NOTICE_MAX_BYTES = 3000

// テーマが変更した、レイアウトの仕様の YAML のディレクトリの名前
const directories = new WeakMap<AssertWorld, string>()
// フックを実行する直前の、テーマの references/ の内容
const before = new WeakMap<AssertWorld, ReadonlyMap<string, string>>()

function inTheme(world: AssertWorld, ...names: readonly string[]): string {
  return path.join(projectOf(world), 'node_modules', THEME_PACKAGE, ...names)
}

function rewrite(file: string, change: (text: string) => string): void {
  const text = readFileSync(file, 'utf8')
  const changed = change(text)
  if (changed === text) throw new Error(`${file} の内容が変わりません`)
  writeFileSync(file, changed)
}

// 語彙に無い category は、1 つの YAML に違反が 1 件だけになる
function breakCategory(text: string): string {
  return text.replace(CATEGORY_LINE, 'category: \'unknown\'')
}

function manyFile(index: number): string {
  return `many-${String(index).padStart(2, '0')}.yaml`
}

// 違反が 1 件ある YAML の内容
function manyText(world: AssertWorld, index: number): string {
  const plain = readFileSync(inTheme(world, 'references', 'plain.yaml'), 'utf8')
  // examples の layout は字下げされているので、行頭の layout だけを変更する
  return breakCategory(plain.replace(/^layout:.*$/m, () => `layout: '${path.parse(manyFile(index)).name}'`))
}

function readReferences(world: AssertWorld): ReadonlyMap<string, string> {
  const directory = inTheme(world, 'references')
  return existsSync(directory) ? new Map(readdirSync(directory).map(name => [name, readFileSync(path.join(directory, name), 'utf8')])) : new Map()
}

// レイアウトの仕様の YAML を編集し、フックが検証するファイルとして記録する
function editReference(world: AssertWorld, change: (text: string) => string): void {
  const file = inTheme(world, directories.get(world) ?? 'references', 'plain.yaml')
  editProjectFile(world, path.relative(projectOf(world), file), change(readFileSync(file, 'utf8')))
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

function editedViolationsOf(world: AssertWorld): string {
  return violationsOf(world, path.basename(editOf(world).file))
}

// ---- 事前条件 ----

Given('テーマのレイアウトの仕様の YAML の 1 つに、スキーマの違反がある', async function (this: AssertWorld) {
  await ensureProject(this)
  rewrite(inTheme(this, 'references', 'cover.yaml'), breakCategory)
})

Given('テーマのレイアウトの仕様の YAML に、スキーマの違反は無い', async function (this: AssertWorld) {
  await ensureProject(this)
})

Given('テーマが、レイアウトの仕様の YAML のディレクトリの名前を変更している', async function (this: AssertWorld) {
  await ensureProject(this)
  rewrite(inTheme(this, 'pecot-theme.json'), (text) => {
    const declaration: unknown = JSON.parse(text)
    return JSON.stringify({ ...isRecord(declaration) && declaration, layouts: { references: 'specs' } }, undefined, 2)
  })
  renameSync(inTheme(this, 'references'), inTheme(this, 'specs'))
  directories.set(this, 'specs')
})

Given('テーマに、複数のレイアウトの仕様に共通の定義の YAML がある', async function (this: AssertWorld) {
  await ensureProject(this)
  const common = inTheme(this, 'references', '_common.yaml')
  assert.ok(existsSync(common))
})

Given('Slidev のプロジェクトに、共通の定義の YAML は無い', function (this: AssertWorld) {
  const common = path.join(projectOf(this), 'references', '_common.yaml')
  assert.equal(existsSync(common), false)
})

Given('テーマが、レイアウトの仕様の YAML のディレクトリを 1 つ指定している', async function (this: AssertWorld) {
  await ensureProject(this)
  const declaration: unknown = JSON.parse(readFileSync(inTheme(this, 'pecot-theme.json'), 'utf8'))
  assert.deepEqual(isRecord(declaration) && declaration['layouts'], { references: 'references' })
})

Given('テーマに、スキーマの違反が 1 件ずつあるレイアウトの仕様の YAML が 99 個ある', async function (this: AssertWorld) {
  await ensureProject(this)
  for (let index = 0; index < 99; index += 1) {
    const file = inTheme(this, 'references', manyFile(index))
    writeFileSync(file, manyText(this, index))
  }
})

// ---- 編集とフック ----

When(/^エージェントが、(?:別の|テーマの)レイアウトの仕様の YAML から、必須の項目を削除する$/, async function (this: AssertWorld) {
  await ensureProject(this)
  editReference(this, text => text.replace(CATEGORY_LINE, ''))
})

When('エージェントが、テーマのレイアウトの仕様の YAML に、引用符を閉じていない行を追加する', function (this: AssertWorld) {
  editReference(this, text => `${text}\nstatus: 'stable\n`)
})

When('エージェントが、テーマのレイアウトの仕様の YAML の、説明の文を変更する', function (this: AssertWorld) {
  editReference(this, text => text.replace(/^description:.*$/m, 'description: \'文章だけを配置するレイアウト。\''))
})

When('エージェントが、共通の定義を参照する正しい YAML を、Slidev のプロジェクトに作成する', function (this: AssertWorld) {
  const plain = readFileSync(inTheme(this, 'references', 'plain.yaml'), 'utf8')
  assert.match(plain, /^includes:\n {2}- _common$/m)
  editProjectFile(this, 'references/plain.yaml', plain)
})

When('エージェントが、そのディレクトリの外に、レイアウトの仕様のスキーマに違反する YAML を作成する', function (this: AssertWorld) {
  editProjectFile(this, 'data/sales.yaml', '- month: 1\n  sales: 100\n')
})

When('エージェントが、Slidev のプロジェクトのレイアウトの仕様の YAML を編集する', function (this: AssertWorld) {
  editProjectFile(this, 'references/plain.yaml', 'layout: \'plain\'\n')
})

When('エージェントが、スキーマの違反が 1 件ある 100 個目の YAML を作成する', function (this: AssertWorld) {
  const file = inTheme(this, 'references', manyFile(99))
  editProjectFile(this, path.relative(projectOf(this), file), manyText(this, 99))
})

When('フックが、レイアウトの仕様の YAML を検証する', async function (this: AssertWorld) {
  before.set(this, readReferences(this))
  await runHook(this, 'file_validate')
})

// ---- 通知 ----

Then('必須の項目の不足が、編集した YAML の名前と一緒に、エージェントに通知される', function (this: AssertWorld) {
  assert.ok(editedViolationsOf(this).includes(CATEGORY_REQUIRED), noticeOf(this))
})

Then('編集していない YAML の違反も、エージェントに通知される', function (this: AssertWorld) {
  assert.match(violationsOf(this, 'cover.yaml'), /^\[category\/known\] .*: unknown /)
})

Then('テーマのどのレイアウトの仕様の YAML も、内容が変わらない', function (this: AssertWorld) {
  const saved = before.get(this) ?? new Map<string, string>()
  assert.notEqual(saved.size, 0)
  assert.deepEqual(readReferences(this), saved)
})

Then('YAML の構文の誤りが、編集した YAML の名前と一緒に、違反としてエージェントに通知される', function (this: AssertWorld) {
  assertNoticed(this, ['references schema violations'])
  assert.ok(editedViolationsOf(this).includes('YAML parse error'), noticeOf(this))
})

// 通知は、見出しと空行の後に検証の結果、空行の後に説明と省略した件数の行が続く
Then('3000 バイトに収まる行までの検証の結果が、エージェントに通知される', function (this: AssertWorld) {
  const lines = noticeOf(this).split('\n').map(line => line.replace(/^ {2}/, ''))
  const body = lines.slice(lines.indexOf('') + 1, lines.lastIndexOf(''))
  const size = Buffer.byteLength(body.join('\n'))
  // 結果は、ファイルの行と違反の行の繰り返しなので、次の行は、最後の行の 1 つ前の行と同じ長さになる
  const next = size + 1 + Buffer.byteLength(body.at(-2) ?? '')
  assert.deepEqual({ within: size <= NOTICE_MAX_BYTES, full: next > NOTICE_MAX_BYTES }, { within: true, full: true }, `${String(size)} バイト`)
})
