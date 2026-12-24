import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then } from '@cucumber/cucumber'

import { isRebaseInProgress } from '../../src/infra/git.js'
import { currentBranch, git, sha, subjects } from './git.js'
import { addLowerCommit, createStack, editSameLine, rebaseUpper, snapshot, squashLowerIntoMain, stopWithConflict } from './stack.js'
import { resultOf } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

Given(literal('子ブランチの作成の後に、親ブランチにコミットが 1 件追加されている'), function (this: CoreWorld) {
  addLowerCommit(createStack(this))
})

Given(/^親ブランチが squash で `main` にマージされ(?:ている|、`main` には別のコミットもある)$/, function (this: CoreWorld) {
  squashLowerIntoMain(createStack(this))
})

Given(literal('親ブランチを別の作業ディレクトリでチェックアウトしている'), function (this: CoreWorld) {
  assert.notEqual(this.stack.lower, this.stack.upper)
  assert.equal(currentBranch(this.stack.lower), 'lower')
})

Given(literal('その作業ディレクトリに、未コミットの変更と未追跡のファイルがある'), function (this: CoreWorld) {
  writeFileSync(path.join(this.stack.lower, 'lower.txt'), 'edited\n')
  writeFileSync(path.join(this.stack.lower, 'untracked.txt'), 'u\n')
})

Given(literal('子ブランチの作業ディレクトリの git の設定で、`rebase.updateRefs` が `true` になっている'), function (this: CoreWorld) {
  const stack = createStack(this)
  addLowerCommit(stack)
  git(stack.upper, ['config', 'rebase.updateRefs', 'true'])
})

Given(literal('ブランチ `marker` が `U1` を指している'), function (this: CoreWorld) {
  git(this.stack.upper, ['branch', 'marker', 'HEAD~1'])
  assert.deepEqual(subjects(this.stack.upper, 'lower~1..marker'), ['U1'])
})

Given(literal('親ブランチと子ブランチが、`base.txt` の同じ行を別の内容に変更している'), function (this: CoreWorld) {
  editSameLine(createStack(this))
})

Given(literal('スタックし直しが `base.txt` のコンフリクトで停止している'), function (this: CoreWorld) {
  stopWithConflict(this)
})

Given(literal('`base.txt` のコンフリクトを解決し、`git add` を実行している'), function (this: CoreWorld) {
  writeFileSync(path.join(this.stack.upper, 'base.txt'), 'resolved\n')
  git(this.stack.upper, ['add', 'base.txt'])
})

Given(literal('`GIT_EDITOR` が、起動すると失敗するコマンドを指している'), () => {
  Object.assign(process.env, { GIT_EDITOR: 'false' })
})

Given(/^(?:子ブランチをスタックし直している|親ブランチに追加されたコミットの上に、子ブランチをスタックし直している)$/, function (this: CoreWorld) {
  const stack = createStack(this)
  addLowerCommit(stack)
  rebaseUpper(stack, 'lower')
})

Given(literal('子ブランチを `origin/main` にスタックし直している'), function (this: CoreWorld) {
  rebaseUpper(this.stack, 'origin/main')
})

Then(/^結果が `(done|conflict)` になる$/, function (this: CoreWorld, expected: string) {
  assert.equal(resultOf(this), expected)
})

Then(literal('結果が `conflict` になり、コンフリクトしたファイルが `base.txt` の 1 件になる'), function (this: CoreWorld) {
  assert.equal(resultOf(this), 'conflict')
  assert.deepEqual(resultOf(this, 1), ['base.txt'])
})

Then(literal('親ブランチの新しい先頭の上に、`U1` と `U2` だけがある'), function (this: CoreWorld) {
  assert.equal(sha(this.stack.upper, 'HEAD~2'), this.before?.lower)
  assert.deepEqual(subjects(this.stack.upper, 'lower..HEAD'), ['U2', 'U1'])
})

Then(literal('`origin/main` の先頭の上に、`U1` と `U2` だけがある'), function (this: CoreWorld) {
  assert.equal(sha(this.stack.upper, 'HEAD~2'), sha(this.stack.upper, 'origin/main'))
  assert.deepEqual(subjects(this.stack.upper, 'origin/main..HEAD'), ['U2', 'U1'])
})

Then(literal('親ブランチの先頭の上に、`U1`・`U2` と `base.txt` を変更したコミットがある'), function (this: CoreWorld) {
  assert.equal(sha(this.stack.upper, 'HEAD~3'), sha(this.stack.upper, 'lower'))
  assert.deepEqual(subjects(this.stack.upper, 'lower..HEAD'), ['U3 edits base', 'U2', 'U1'])
})

Then(literal('親ブランチの先頭と、作業ディレクトリの未コミットの変更と未追跡のファイルが、スタックし直す前と一致する'), function (this: CoreWorld) {
  const after = snapshot(this.stack)
  assert.equal(after.lower, this.before?.lower)
  assert.equal(after.lowerFiles, this.before?.lowerFiles)
})

Then(literal('`marker` の指すコミットが、スタックし直す前と一致する'), function (this: CoreWorld) {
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

Then(literal('作業ディレクトリのブランチが `upper` になり、スタックし直しの途中ではなくなる'), function (this: CoreWorld) {
  assert.equal(currentBranch(this.stack.upper), 'upper')
  assert.equal(isRebaseInProgress(this.stack.upper), false)
})
