import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'

import { abortRebase, conflictedFiles, continueRebase, isRebaseInProgress, rebaseOnto } from '../../../../../../libs/workflow-core/src/infra/git.js'
import { currentBranch, git, sha, subjects } from './git.js'
import { addLowerCommit, createStack, editSameLine, MISSING_BRANCH, rebaseUpper, replaceUpperWithPartialClone, snapshot, squashLowerIntoMain, stopWithConflict } from './stack.js'
import { elapsedOf, resultOf, runTool } from './tool.js'
import { coreOf, literal, TOOL_STEP } from './state.js'
import type { CoreState } from './state.js'

Given(literal('子ブランチの作成の後に、親ブランチにコミットが 1 件追加されている'), function (this: World) {
  const core = coreOf(this)
  addLowerCommit(createStack(core))
})

Given(literal('親ブランチが、squash で main にマージされている'), function (this: World) {
  const core = coreOf(this)
  // 前の step がスタックを作成していれば、そのスタックを使う
  squashLowerIntoMain(core.currentStack ?? createStack(core))
  core.excludedBase = 'origin/main'
})

Given(literal('親ブランチを、別の作業ディレクトリでチェックアウトしている'), function (this: World) {
  const core = coreOf(this)
  assert.notEqual(core.stack.lower, core.stack.upper)
  assert.equal(currentBranch(core.stack.lower), 'lower')
})

Given(literal('その作業ディレクトリに、未コミットの変更と未追跡のファイルがある'), function (this: World) {
  const core = coreOf(this)
  writeFileSync(path.join(core.stack.lower, 'lower.txt'), 'edited\n')
  writeFileSync(path.join(core.stack.lower, 'untracked.txt'), 'u\n')
})

Given(literal('スタックし直しと一緒にほかのブランチを移動する git の設定が、有効になっている'), function (this: World) {
  const core = coreOf(this)
  git(core.stack.upper, ['config', 'rebase.updateRefs', 'true'])
})

Given(literal('別のブランチが、子ブランチのコミットを指している'), function (this: World) {
  const core = coreOf(this)
  git(core.stack.upper, ['branch', 'marker', 'HEAD~1'])
  assert.deepEqual(subjects(core.stack.upper, 'lower~1..marker'), ['U1'])
})

Given(literal('親ブランチと子ブランチが、同じファイルの同じ行を別の内容に変更している'), function (this: World) {
  const core = coreOf(this)
  editSameLine(createStack(core))
})

Given(literal('スタックし直しが、コンフリクトで停止している'), function (this: World) {
  const core = coreOf(this)
  stopWithConflict(core)
})

Given(literal('コンフリクトが解決されている'), function (this: World) {
  const core = coreOf(this)
  writeFileSync(path.join(core.stack.upper, 'base.txt'), 'resolved\n')
  git(core.stack.upper, ['add', 'base.txt'])
})

Given(literal('エディタを起動すると失敗する環境になっている'), () => {
  Object.assign(process.env, { GIT_EDITOR: 'false' })
})

Given(literal('子ブランチをスタックし直している'), function (this: World) {
  const core = coreOf(this)
  const stack = createStack(core)
  addLowerCommit(stack)
  rebaseUpper(stack, 'lower')
})

Given(literal('子ブランチを、remote の main にスタックし直している'), function (this: World) {
  const core = coreOf(this)
  rebaseUpper(core.stack, 'origin/main')
})

Given(literal('スタックし直す先のブランチが存在しない'), function (this: World) {
  const core = coreOf(this)
  assert.equal(git(createStack(core).upper, ['branch', '--all', '--list', `*${MISSING_BRANCH}`]), '')
})

Given(literal('リポジトリが、ファイルの中身を省いて clone されている'), function (this: World) {
  const core = coreOf(this)
  replaceUpperWithPartialClone(core)
  assert.equal(git(core.stack.upper, ['config', 'remote.origin.partialclonefilter']).trim(), 'blob:none')
})

Given(literal('スタックし直しに必要なファイルの中身が、リポジトリに無い'), function (this: World) {
  const core = coreOf(this)
  const objects = git(core.stack.upper, ['rev-list', '--objects', '--missing=print', 'upper..lower']).split('\n')
  assert.equal(objects.filter(line => line.startsWith('?')).length, 1)
})

When(literal('ツールが、子のブランチを親のブランチの新しい先頭にスタックし直す'), TOOL_STEP, async function (this: World) {
  const core = coreOf(this)
  await runTool(core, () => rebaseOnto(core.stack.upper, 'lower', core.stack.recordedBase))
})

When(literal('ツールが、子ブランチを親ブランチにスタックし直す'), TOOL_STEP, async function (this: World) {
  const core = coreOf(this)
  await runTool(core, () => rebaseOnto(core.stack.upper, 'lower', core.stack.recordedBase))
})

When(literal('ツールが、存在しないブランチに、子ブランチをスタックし直す'), TOOL_STEP, async function (this: World) {
  const core = coreOf(this)
  await runTool(core, () => rebaseOnto(core.stack.upper, MISSING_BRANCH, core.stack.recordedBase))
})

When(literal('ツールが、スタックし直しを続行する'), TOOL_STEP, async function (this: World) {
  const core = coreOf(this)
  await runTool(core, () => continueRebase(core.stack.upper))
})

When(literal('ツールが、スタックし直しを中止する'), TOOL_STEP, async function (this: World) {
  const core = coreOf(this)
  await runTool(core, () => {
    abortRebase(core.stack.upper)
  })
})

Then(literal('入力を待たずに、スタックし直しが停止する'), function (this: World) {
  const core = coreOf(this)
  assert.ok(isRebaseInProgress(core.stack.upper))
  assert.ok(elapsedOf(core) < 5000, `${String(elapsedOf(core))} ms`)
})

Then(literal('スタックし直しが完了する'), function (this: World) {
  const core = coreOf(this)
  assert.equal(resultOf(core), 'done')
})

// step は、pr_restack の Scenario と共通の common-tools.ts に定義がある
export function requireConflict(core: CoreState): void {
  assert.equal(resultOf(core), 'conflict')
}

Then(literal('コンフリクトしたファイルとして、そのファイルだけが返る'), function (this: World) {
  const core = coreOf(this)
  assert.deepEqual(conflictedFiles(core.stack.upper), ['base.txt'])
})

Then(literal('子ブランチのコミットが、親ブランチの先頭の上に元の順に並ぶ'), function (this: World) {
  const core = coreOf(this)
  assert.equal(sha(core.stack.upper, 'HEAD~3'), sha(core.stack.upper, 'lower'))
  assert.deepEqual(subjects(core.stack.upper, 'lower..HEAD'), ['U3 edits base', 'U2', 'U1'])
})

Then(literal('親ブランチの先頭と、作業ディレクトリの未コミットの変更と未追跡のファイルが、スタックし直す前と一致する'), function (this: World) {
  const core = coreOf(this)
  const after = snapshot(core.stack)
  assert.equal(after.lower, core.before?.lower)
  assert.equal(after.lowerFiles, core.before?.lowerFiles)
})

Then(literal('別のブランチの指すコミットが、スタックし直す前と一致する'), function (this: World) {
  const core = coreOf(this)
  assert.notEqual(core.before?.marker, '')
  assert.equal(snapshot(core.stack).marker, core.before?.marker)
})

Then(literal('子ブランチの作業ディレクトリだけが、スタックし直しの途中になる'), function (this: World) {
  const core = coreOf(this)
  assert.equal(isRebaseInProgress(core.stack.upper), true)
  assert.equal(isRebaseInProgress(core.stack.lower), false)
})

Then(literal('子ブランチの作業ディレクトリが、スタックし直しの途中のままになる'), function (this: World) {
  const core = coreOf(this)
  assert.equal(isRebaseInProgress(core.stack.upper), true)
})

Then(/^子ブランチの作業ディレクトリが、スタックし直しの途中(?:ではなくなる|にならない)$/, function (this: World) {
  const core = coreOf(this)
  assert.equal(isRebaseInProgress(core.stack.upper), false)
})

Then(literal('子ブランチの先頭が、スタックし直す前のコミットになる'), function (this: World) {
  const core = coreOf(this)
  assert.equal(resultOf(core), undefined)
  assert.equal(sha(core.stack.upper, 'refs/heads/upper'), core.before?.upper)
})

Then(/^作業ディレクトリのブランチが、子ブランチ(?:に|のままに)なる$/, function (this: World) {
  const core = coreOf(this)
  assert.equal(currentBranch(core.stack.upper), 'upper')
})
