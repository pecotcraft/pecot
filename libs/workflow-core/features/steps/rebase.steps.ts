import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'

import { abortRebase, conflictedFiles, continueRebase, isRebaseInProgress, rebaseOnto } from '../../src/infra/git.js'
import { currentBranch, git, sha, subjects } from './git.js'
import { addLowerCommit, createStack, editSameLine, MISSING_BRANCH, rebaseUpper, replaceUpperWithPartialClone, snapshot, squashLowerIntoMain, stopWithConflict } from './stack.js'
import { elapsedOf, resultOf, runTool } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

Given(literal('子ブランチの作成の後に、親ブランチにコミットが 1 件追加されている'), function (this: CoreWorld) {
  addLowerCommit(createStack(this))
})

Given(literal('親ブランチが、squash で main にマージされている'), function (this: CoreWorld) {
  // 前の step がスタックを作成していれば、そのスタックを使う
  squashLowerIntoMain(this.currentStack ?? createStack(this))
  this.excludedBase = 'origin/main'
})

Given(literal('親ブランチを、別の作業ディレクトリでチェックアウトしている'), function (this: CoreWorld) {
  assert.notEqual(this.stack.lower, this.stack.upper)
  assert.equal(currentBranch(this.stack.lower), 'lower')
})

Given(literal('その作業ディレクトリに、未コミットの変更と未追跡のファイルがある'), function (this: CoreWorld) {
  writeFileSync(path.join(this.stack.lower, 'lower.txt'), 'edited\n')
  writeFileSync(path.join(this.stack.lower, 'untracked.txt'), 'u\n')
})

Given(literal('スタックし直しと一緒にほかのブランチを移動する git の設定が、有効になっている'), function (this: CoreWorld) {
  git(this.stack.upper, ['config', 'rebase.updateRefs', 'true'])
})

Given(literal('別のブランチが、子ブランチのコミットを指している'), function (this: CoreWorld) {
  git(this.stack.upper, ['branch', 'marker', 'HEAD~1'])
  assert.deepEqual(subjects(this.stack.upper, 'lower~1..marker'), ['U1'])
})

Given(literal('親ブランチと子ブランチが、同じファイルの同じ行を別の内容に変更している'), function (this: CoreWorld) {
  editSameLine(createStack(this))
})

Given(literal('スタックし直しが、コンフリクトで停止している'), function (this: CoreWorld) {
  stopWithConflict(this)
})

Given(literal('コンフリクトが解決されている'), function (this: CoreWorld) {
  writeFileSync(path.join(this.stack.upper, 'base.txt'), 'resolved\n')
  git(this.stack.upper, ['add', 'base.txt'])
})

Given(literal('エディタを起動すると失敗する環境になっている'), () => {
  Object.assign(process.env, { GIT_EDITOR: 'false' })
})

Given(literal('子ブランチをスタックし直している'), function (this: CoreWorld) {
  const stack = createStack(this)
  addLowerCommit(stack)
  rebaseUpper(stack, 'lower')
})

Given(literal('子ブランチを、remote の main にスタックし直している'), function (this: CoreWorld) {
  rebaseUpper(this.stack, 'origin/main')
})

Given(literal('スタックし直す先のブランチが存在しない'), function (this: CoreWorld) {
  assert.equal(git(createStack(this).upper, ['branch', '--all', '--list', `*${MISSING_BRANCH}`]), '')
})

Given(literal('リポジトリが、ファイルの中身を省いて clone されている'), function (this: CoreWorld) {
  replaceUpperWithPartialClone(this)
  assert.equal(git(this.stack.upper, ['config', 'remote.origin.partialclonefilter']).trim(), 'blob:none')
})

Given(literal('スタックし直しに必要なファイルの中身が、リポジトリに無い'), function (this: CoreWorld) {
  const objects = git(this.stack.upper, ['rev-list', '--objects', '--missing=print', 'upper..lower']).split('\n')
  assert.equal(objects.filter(line => line.startsWith('?')).length, 1)
})

When(literal('ツールが、子のブランチを親のブランチの新しい先頭にスタックし直す'), async function (this: CoreWorld) {
  await runTool(this, () => rebaseOnto(this.stack.upper, 'lower', this.stack.recordedBase))
})

When(literal('ツールが、子ブランチを親ブランチにスタックし直す'), async function (this: CoreWorld) {
  await runTool(this, () => rebaseOnto(this.stack.upper, 'lower', this.stack.recordedBase))
})

When(literal('ツールが、存在しないブランチに、子ブランチをスタックし直す'), async function (this: CoreWorld) {
  await runTool(this, () => rebaseOnto(this.stack.upper, MISSING_BRANCH, this.stack.recordedBase))
})

When(literal('ツールが、スタックし直しを続行する'), async function (this: CoreWorld) {
  await runTool(this, () => continueRebase(this.stack.upper))
})

When(literal('ツールが、スタックし直しを中止する'), async function (this: CoreWorld) {
  await runTool(this, () => {
    abortRebase(this.stack.upper)
  })
})

Then(literal('入力を待たずに、スタックし直しが停止する'), function (this: CoreWorld) {
  assert.ok(isRebaseInProgress(this.stack.upper))
  assert.ok(elapsedOf(this) < 5000, `${String(elapsedOf(this))} ms`)
})

Then(literal('スタックし直しが完了する'), function (this: CoreWorld) {
  assert.equal(resultOf(this), 'done')
})

Then(literal('スタックし直しが、コンフリクトで停止する'), function (this: CoreWorld) {
  assert.equal(resultOf(this), 'conflict')
})

Then(literal('コンフリクトしたファイルとして、そのファイルだけが返る'), function (this: CoreWorld) {
  assert.deepEqual(conflictedFiles(this.stack.upper), ['base.txt'])
})

Then(literal('子ブランチのコミットが、親ブランチの先頭の上に元の順に並ぶ'), function (this: CoreWorld) {
  assert.equal(sha(this.stack.upper, 'HEAD~3'), sha(this.stack.upper, 'lower'))
  assert.deepEqual(subjects(this.stack.upper, 'lower..HEAD'), ['U3 edits base', 'U2', 'U1'])
})

Then(literal('親ブランチの先頭と、作業ディレクトリの未コミットの変更と未追跡のファイルが、スタックし直す前と一致する'), function (this: CoreWorld) {
  const after = snapshot(this.stack)
  assert.equal(after.lower, this.before?.lower)
  assert.equal(after.lowerFiles, this.before?.lowerFiles)
})

Then(literal('別のブランチの指すコミットが、スタックし直す前と一致する'), function (this: CoreWorld) {
  assert.notEqual(this.before?.marker, '')
  assert.equal(snapshot(this.stack).marker, this.before?.marker)
})

Then(literal('子ブランチの作業ディレクトリだけが、スタックし直しの途中になる'), function (this: CoreWorld) {
  assert.equal(isRebaseInProgress(this.stack.upper), true)
  assert.equal(isRebaseInProgress(this.stack.lower), false)
})

Then(literal('子ブランチの作業ディレクトリが、スタックし直しの途中のままになる'), function (this: CoreWorld) {
  assert.equal(isRebaseInProgress(this.stack.upper), true)
})

Then(/^子ブランチの作業ディレクトリが、スタックし直しの途中(?:ではなくなる|にならない)$/, function (this: CoreWorld) {
  assert.equal(isRebaseInProgress(this.stack.upper), false)
})

Then(literal('子ブランチの先頭が、スタックし直す前のコミットになる'), function (this: CoreWorld) {
  assert.equal(resultOf(this), undefined)
  assert.equal(sha(this.stack.upper, 'refs/heads/upper'), this.before?.upper)
})

Then(/^作業ディレクトリのブランチが、子ブランチ(?:に|のままに)なる$/, function (this: CoreWorld) {
  assert.equal(currentBranch(this.stack.upper), 'upper')
})
