import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import { fetchRemote, hasSameTree, remoteBranchHead, remoteOnlyChanges, resetHardTo } from '../../src/infra/git.js'
import { commitFile, git, sha } from './git.js'
import { addLowerCommit, createStack, MISSING_BRANCH, MISSING_REMOTE, rewriteRemoteUpper } from './stack.js'
import { resultOf, runTool } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

// 1〜20 の行のファイル。line の行だけを content に置き換える
function numbered(line = 0, content = ''): string {
  return Array.from({ length: 20 }, (_, index) => `${index + 1 === line ? content : String(index + 1)}\n`).join('')
}

Given(literal('手元の子ブランチの先頭が、remote の子ブランチの先頭と異なる'), function (this: CoreWorld) {
  const { upper } = createStack(this)
  commitFile(upper, 'local.txt', 'x\n', 'local')
  assert.notEqual(sha(upper, 'HEAD'), sha(upper, 'origin/upper'))
})

Given(literal('GitHub が、remote の子ブランチを main の上に書き換えている'), function (this: CoreWorld) {
  rewriteRemoteUpper(this)
})

Given(literal('remote の子ブランチに、レビューの提案を適用したコミットが追加されている'), function (this: CoreWorld) {
  // 前の step がスタックを作成していれば、そのスタックを使う
  const { origin } = this.currentStack ?? createStack(this)
  const clone = this.temporaryDirectory()
  git(clone, ['clone', '-q', '-b', 'upper', origin, '.'])
  this.suggestion = commitFile(clone, 'suggestion.txt', 's\n', 'apply suggestion')
  git(clone, ['push', '-q', 'origin', 'upper'])
})

Given(literal('remote の親ブランチにも、新しいコミットがある'), function (this: CoreWorld) {
  addLowerCommit(this.stack)
  git(this.stack.lower, ['push', '-q', 'origin', 'lower'])
})

Given(literal('子ブランチがファイルの 8 行目を、親ブランチの修正が同じファイルの 5 行目を変更している'), function (this: CoreWorld) {
  const stack = createStack(this)
  const recordedBase = commitFile(stack.lower, 'f.txt', numbered(), 'L2')
  git(stack.upper, ['rebase', '-q', 'lower'])
  commitFile(stack.upper, 'f.txt', numbered(8, 'upper'), 'U3')
  commitFile(stack.lower, 'f.txt', numbered(5, 'fixed'), 'fix near the upper change')
  git(stack.upper, ['push', '-q', '-f', 'origin', 'lower', 'upper'])
  this.currentStack = { ...stack, recordedBase }
})

Given(literal('ツールが、remote から fetch している'), async function (this: CoreWorld) {
  const fetched = await fetchRemote(this.stack.upper, 'origin')
  assert.equal(fetched.succeeded, true, fetched.stderr)
})

Given(literal('先頭を確認するブランチが、remote にある'), function (this: CoreWorld) {
  assert.equal(sha(createStack(this).origin, `refs/heads/${this.branch}`), this.stack.recordedBase)
})

Given(literal('先頭を確認するブランチが、remote に無い'), function (this: CoreWorld) {
  this.branch = MISSING_BRANCH
  assert.equal(git(createStack(this).origin, ['branch', '--list', MISSING_BRANCH]), '')
})

Given(literal('比較する remote のブランチが存在しない'), function (this: CoreWorld) {
  assert.equal(git(createStack(this).upper, ['branch', '--all', '--list', `*${MISSING_BRANCH}`]), '')
})

Given(/^(?:ツールが、remote に接続できない|fetch する remote が存在しない)$/, function (this: CoreWorld) {
  this.remote = MISSING_REMOTE
  assert.equal(git(createStack(this).upper, ['remote']).trim(), 'origin')
})

When(literal('ツールが、remote のブランチの先頭を確認する'), async function (this: CoreWorld) {
  await runTool(this, async () => await remoteBranchHead(this.workingDirectory, this.remote, this.branch))
})

When(literal('ツールが、remote から fetch する'), async function (this: CoreWorld) {
  await runTool(this, async () => await fetchRemote(this.workingDirectory, this.remote))
})

When(literal('ツールが、子ブランチを、存在しない remote のブランチと比較する'), async function (this: CoreWorld) {
  await runTool(this, () => hasSameTree(this.stack.upper, 'HEAD', `origin/${MISSING_BRANCH}`))
})

When(literal('ツールが、手元の子ブランチを remote の子ブランチに一致させる'), async function (this: CoreWorld) {
  await runTool(this, () => {
    resetHardTo(this.stack.upper, 'origin/upper')
  })
})

When(literal('ツールが、remote の子ブランチにだけあるコミットの一覧を取得する'), async function (this: CoreWorld) {
  const { upper, recordedBase } = this.stack
  await runTool(this, () => remoteOnlyChanges(upper, 'upper', 'origin/upper', [recordedBase, this.excludedBase]))
})

Then(literal('手元の子ブランチの先頭が、remote の子ブランチと同じコミットになる'), function (this: CoreWorld) {
  assert.equal(resultOf(this), undefined)
  assert.equal(sha(this.stack.upper, 'refs/heads/upper'), sha(this.stack.upper, 'origin/upper'))
})

Then(literal('一覧が空になる'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), [])
})

Then(literal('一覧が、GitHub が書き換えたコミットの 1 件になる'), function (this: CoreWorld) {
  // 書き換えられた U3 だけが、手元のコミットと一致しない
  assert.deepEqual(resultOf(this), [sha(this.stack.upper, 'origin/upper')])
})

Then(literal('一覧が、レビューの提案を適用したコミットの 1 件になる'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), [this.suggestion])
})

Then(literal('remote に接続できたことと、先頭の SHA が返る'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), { isReachable: true, sha: this.stack.recordedBase })
})

Then(literal('remote に接続できたことだけが返る'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), { isReachable: true, sha: undefined })
})

Then(literal('remote に接続できないことが返る'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), { isReachable: false })
})

Then(literal('fetch が失敗する'), function (this: CoreWorld) {
  assert.partialDeepStrictEqual(resultOf(this), { succeeded: false })
})
