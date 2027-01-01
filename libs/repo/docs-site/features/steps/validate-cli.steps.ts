import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'
import { z } from 'zod'

import { writeDescriptions } from '../../tests/helpers/descriptions.js'
import { literal, REPO_ROOT, runInterfaceSpec, temporaryDirectory, writeText } from './world.js'
import type { RequirementsWorld } from './world.js'

// 定義書とソースがそろい、validate の指摘が無いリポジトリ
const VALID = path.join(REPO_ROOT, 'libs/repo/docs-site/tests/fixtures/valid')
const TARGETS = 'libs/repo/docs-site/targets.json'
const PLUGIN = 'pecot-workflow'
const TRACKED_SOURCE = 'plugins/pecot-workflow/cli/core/session.py'
const UNTRACKED_SOURCE = 'plugins/pecot-workflow/cli/core/unlisted.py'
const LIBRARY_SOURCE = 'libs/core/src/auth.ts'
const LIBRARY_GLOB = '../../libs/core/src/*.ts'
const OUTSIDE_GLOB = '../../../outside/*.ts'
const UNLISTED = 'UNLISTED'
const UNTRACKED_TEST = 'plugins/pecot-workflow/cli/tests/test_unlisted.py'
const TEST_GLOB = 'cli/tests/*.py'
const UNDEFINED_ID = 'PW-UNLISTED-99'
// 誤りがあるときの終了コードと、検査できないときの終了コード
const FAILED = 1
const NOT_CHECKED = 2

const pluginSchema = z.object({ sources: z.array(z.string()), tests: z.array(z.string()) }).loose()
const targetsSchema = z.object({ plugins: z.record(z.string(), pluginSchema) }).loose()

function git(root: string, arguments_: readonly string[]): void {
  const run = spawnSync('git', arguments_, { cwd: root, encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
}

// リポジトリのファイルを git に追跡させる。git のテストダブルは、すべてのファイルを追跡していると答える
export function track(world: RequirementsWorld): void {
  if (world.fakeBin === '') git(world.directory, ['add', '--all'])
}

// 指摘の無いリポジトリを一時のディレクトリに写す。isTracked が true なら、git に追跡させる
export function copyValid(world: RequirementsWorld, isTracked: boolean, source = VALID): void {
  world.directory = temporaryDirectory()
  cpSync(source, world.directory, { recursive: true })
  writeDescriptions(world.directory)
  if (!isTracked || world.fakeBin !== '') return
  git(world.directory, ['-c', 'advice.defaultBranchName=false', 'init', '--quiet'])
  git(world.directory, ['add', '--all'])
}

// targets.json のプラグインのソースに、glob を追加する
export function addSourceGlob(world: RequirementsWorld, glob: string): void {
  const text = readFileSync(path.join(world.directory, TARGETS), 'utf8')
  const targets = targetsSchema.parse(JSON.parse(text))
  const plugin = targets.plugins[PLUGIN]
  assert.ok(plugin, `targets.json に ${PLUGIN} が無い`)
  plugin.sources.push(glob)
  writeText(world.directory, TARGETS, `${JSON.stringify(targets, undefined, 2)}\n`)
  track(world)
}

// targets.json のプラグインのテストに、glob を追加する。isTracked が true なら、変更を git に追跡させる
export function addTestGlob(world: RequirementsWorld, isTracked: boolean, glob = TEST_GLOB): void {
  const text = readFileSync(path.join(world.directory, TARGETS), 'utf8')
  const targets = targetsSchema.parse(JSON.parse(text))
  const plugin = targets.plugins[PLUGIN]
  assert.ok(plugin, `targets.json に ${PLUGIN} が無い`)
  plugin.tests.push(glob)
  writeText(world.directory, TARGETS, `${JSON.stringify(targets, undefined, 2)}\n`)
  if (isTracked) track(world)
}

Given(literal('検証の対象に、git に追加していないファイルがある'), function (this: RequirementsWorld) {
  copyValid(this, true)
  writeText(this.directory, UNTRACKED_SOURCE, '')
})

Given(literal('そのファイルが、定義書に記載の無い環境変数を読み取っている'), function (this: RequirementsWorld) {
  writeText(this.directory, UNTRACKED_SOURCE, `import os\nx = os.environ["${UNLISTED}"]\n`)
})

Given(literal('git が追跡しているプラグインのソースのファイルが、作業ツリーに無い'), function (this: RequirementsWorld) {
  copyValid(this, true)
  rmSync(path.join(this.directory, TRACKED_SOURCE))
})

Given(literal('検証の対象に、プラグインの外にある共有ライブラリのファイルがある'), function (this: RequirementsWorld) {
  copyValid(this, true)
  addSourceGlob(this, LIBRARY_GLOB)
})

Given(literal('その共有ライブラリのファイルが、定義書に記載の無い環境変数を読み取っている'), function (this: RequirementsWorld) {
  writeText(this.directory, LIBRARY_SOURCE, `export const value = process.env.${UNLISTED}\n`)
  track(this)
})

Given(literal('検証の対象に、リポジトリの外部のファイルの指定がある'), function (this: RequirementsWorld) {
  copyValid(this, true)
  addSourceGlob(this, OUTSIDE_GLOB)
})

Given(literal('git のリポジトリでないディレクトリに、プラグインのソースとインタフェース定義書がある'), function (this: RequirementsWorld) {
  copyValid(this, false)
})

Given(literal('照合の対象に、git に追加していないテストのファイルがある'), function (this: RequirementsWorld) {
  copyValid(this, true)
  addTestGlob(this, true)
  writeText(this.directory, UNTRACKED_TEST, '')
})

Given(literal('そのテストのファイルに、定義書に記載の無い ID がある'), function (this: RequirementsWorld) {
  writeText(this.directory, UNTRACKED_TEST, `# ${UNDEFINED_ID}\n`)
})

Given(literal('git のリポジトリでないディレクトリに、プラグインのテストとインタフェース定義書がある'), function (this: RequirementsWorld) {
  copyValid(this, false)
  addTestGlob(this, false)
})

When(literal('開発者が、インタフェース定義書を検証する'), function (this: RequirementsWorld) {
  runInterfaceSpec(this, 'validate')
})

When(literal('開発者が、テストに記載した ID を、インタフェース定義書と照合する'), function (this: RequirementsWorld) {
  runInterfaceSpec(this, 'links')
})

function assertStatus(world: RequirementsWorld, status: number): void {
  assert.equal(world.command?.status, status, `標準出力: ${world.command?.stdout ?? ''}\n標準エラー: ${world.command?.stderr ?? ''}`)
}

Then(/^(?:検証|照合)が成功する$/u, function (this: RequirementsWorld) {
  assertStatus(this, 0)
})

Then(/^(?:検証|照合|要件の一覧の取得)が失敗する$/u, function (this: RequirementsWorld) {
  assertStatus(this, FAILED)
})

Then(/^(?:検証|照合)できずに、エラーで終了する$/u, function (this: RequirementsWorld) {
  assertStatus(this, NOT_CHECKED)
})

Then(literal('誤りが 1 件も報告されない'), function (this: RequirementsWorld) {
  assert.deepEqual([this.command?.stdout, this.command?.stderr], ['', ''])
})

Then(literal('その環境変数の記載の不足が、共有ライブラリのファイルの場所とともに報告される'), function (this: RequirementsWorld) {
  const text = this.command?.stderr ?? ''
  assert.ok(text.includes(`${UNLISTED} is read by ${LIBRARY_SOURCE} but not listed\n`), `標準エラー: ${text}`)
})

Then(literal('検証の対象がリポジトリの外部にあることが報告される'), function (this: RequirementsWorld) {
  assert.match(this.command?.stderr ?? '', /^error: .*a source glob points outside the repository\n$/u)
})

Then(literal('git からファイルの一覧を取得できないことが報告される'), function (this: RequirementsWorld) {
  assert.match(this.command?.stderr ?? '', /^error: .*git ls-files failed \(is it a git repository\?\)\n$/u)
})
