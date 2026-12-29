import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'
import { z } from 'zod'

import { writeDescriptions } from '../../tests/helpers/descriptions.js'
import { literal, REPO_ROOT, runDocumentString, temporaryDirectory, writeText } from './world.js'
import type { RequirementsWorld } from './world.js'

// 定義書とソースがそろい、validate の指摘が無いリポジトリ
const VALID = path.join(REPO_ROOT, 'libs/docs-site/tests/fixtures/valid')
const TARGETS = 'libs/docs-site/targets.json'
const PLUGIN = 'pecot-workflow'
const TRACKED_SOURCE = 'plugins/pecot-workflow/cli/core/session.py'
const UNTRACKED_SOURCE = 'plugins/pecot-workflow/cli/core/unlisted.py'
const LIBRARY_SOURCE = 'libs/core/src/auth.ts'
const UNLISTED = 'UNLISTED'
const UNTRACKED_TEST = 'plugins/pecot-workflow/cli/tests/test_unlisted.py'
const TEST_GLOB = 'cli/tests/*.py'
const UNDEFINED_ID = 'PW-UNLISTED-99'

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

function stderr(world: RequirementsWorld): string {
  const command = world.command
  assert.ok(command, 'When の step が実行されていない')
  return command.stderr
}

Given(literal('`targets.json` のソースの指定に一致する、git に追加していないファイルがある'), function (this: RequirementsWorld) {
  copyValid(this, true)
  writeText(this.directory, UNTRACKED_SOURCE, '')
})

Given(literal('そのファイルが、定義書に記載の無い環境変数を読み取っている'), function (this: RequirementsWorld) {
  writeText(this.directory, UNTRACKED_SOURCE, `import os\nx = os.environ["${UNLISTED}"]\n`)
})

Given(literal('git が追跡しているプラグインのソースのファイルを、作業ツリーから削除している'), function (this: RequirementsWorld) {
  copyValid(this, true)
  rmSync(path.join(this.directory, TRACKED_SOURCE))
})

Given(literal('`targets.json` のプラグインのソースに、`../../libs/core/src/*.ts` を指定している'), function (this: RequirementsWorld) {
  copyValid(this, true)
  addSourceGlob(this, '../../libs/core/src/*.ts')
})

Given(literal('git が追跡している `libs/core/src/auth.ts` が、定義書に記載の無い環境変数を読み取っている'), function (this: RequirementsWorld) {
  writeText(this.directory, LIBRARY_SOURCE, `export const value = process.env.${UNLISTED}\n`)
  track(this)
})

Given(literal('`targets.json` のプラグインのソースに、`../../../outside/*.ts` を指定している'), function (this: RequirementsWorld) {
  copyValid(this, true)
  addSourceGlob(this, '../../../outside/*.ts')
})

Given(literal('git のリポジトリでないディレクトリに、`targets.json` でソースを指定したプラグインと定義書がある'), function (this: RequirementsWorld) {
  copyValid(this, false)
})

Given(literal('`targets.json` のテストの指定に一致する、git に追加していないファイルがある'), function (this: RequirementsWorld) {
  copyValid(this, true)
  addTestGlob(this, true)
  writeText(this.directory, UNTRACKED_TEST, '')
})

Given(literal('そのファイルに、定義書に記載の無い ID がある'), function (this: RequirementsWorld) {
  writeText(this.directory, UNTRACKED_TEST, `# ${UNDEFINED_ID}\n`)
})

Given(literal('git のリポジトリでないディレクトリに、`targets.json` でテストを指定したプラグインと定義書がある'), function (this: RequirementsWorld) {
  copyValid(this, false)
  addTestGlob(this, false)
})

When(literal('開発者が `interface-spec links --root <リポジトリ>` を実行する'), function (this: RequirementsWorld, documentString: string) {
  this.command = runDocumentString(documentString, { FIXTURE: this.directory }, REPO_ROOT, this.fakeBin)
})

When(literal('開発者が `interface-spec links --root <ディレクトリ>` を実行する'), function (this: RequirementsWorld, documentString: string) {
  this.command = runDocumentString(documentString, { FIXTURE: this.directory }, REPO_ROOT, this.fakeBin)
})

When(literal('開発者が `interface-spec validate --root <リポジトリ>` を実行する'), function (this: RequirementsWorld, documentString: string) {
  this.command = runDocumentString(documentString, { FIXTURE: this.directory }, REPO_ROOT, this.fakeBin)
})

When(literal('開発者が `interface-spec validate --root <ディレクトリ>` を実行する'), function (this: RequirementsWorld, documentString: string) {
  this.command = runDocumentString(documentString, { FIXTURE: this.directory }, REPO_ROOT, this.fakeBin)
})

Then(literal('何も出力せず、終了コードが 0 になる'), function (this: RequirementsWorld) {
  assert.deepEqual(this.command, { status: 0, stdout: '', stderr: '' })
})

Then(literal('`libs/core/src/auth.ts` とその環境変数の名前を含むエラーを出力する'), function (this: RequirementsWorld) {
  const line = stderr(this).split('\n').find(item => item.includes(LIBRARY_SOURCE))
  assert.ok(line?.includes(UNLISTED), `ファイルと環境変数の名前を含む行が無い: ${stderr(this)}`)
})

Then(literal('ソースの指定がリポジトリの外部であるというエラーを出力する'), function (this: RequirementsWorld) {
  assert.match(stderr(this), /^error: .*a source glob points outside the repository\n$/u)
})

Then(literal('git からファイルの一覧を取得できないというエラーを出力する'), function (this: RequirementsWorld) {
  assert.match(stderr(this), /^error: .*git ls-files failed \(is it a git repository\?\)\n$/u)
})
