import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import { commitFile, currentBranch, git, sha } from './git.js'
import { addLowerCommit, createStack, rebaseUpper, rewriteRemoteUpper, squashLowerIntoMain } from './stack.js'
import { resultOf } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

// 1〜20 の行のファイル。line の行だけを content に置き換える
function numbered(line = 0, content = ''): string {
  return Array.from({ length: 20 }, (_, index) => `${index + 1 === line ? content : String(index + 1)}\n`).join('')
}

function addSuggestion(world: CoreWorld, clone: string, refspec: string): void {
  world.suggestion = commitFile(clone, 'suggestion.txt', 's\n', 'apply suggestion')
  git(clone, ['push', '-q', 'origin', refspec])
}

Given(literal('GitHub が remote の子ブランチを `main` の上に書き換え、手元でも子ブランチを `origin/main` にスタックし直している'), function (this: CoreWorld) {
  rewriteRemoteUpper(this)
  git(this.stack.upper, ['fetch', '-q', 'origin', 'main'])
  rebaseUpper(this.stack, 'origin/main')
})

Given(literal('手元の子ブランチと `origin/upper` の SHA が異なる'), function (this: CoreWorld) {
  assert.notEqual(sha(this.stack.upper, 'HEAD'), sha(this.stack.upper, 'origin/upper'))
})

Given(literal('`origin/upper` が、スタックし直す前の位置に残っている'), function (this: CoreWorld) {
  assert.equal(sha(this.stack.upper, 'origin/upper~2'), this.stack.recordedBase)
})

Given(literal('作業ディレクトリのブランチが `upper` で、先頭の SHA が `origin/upper` と異なる'), function (this: CoreWorld) {
  const { upper } = createStack(this)
  commitFile(upper, 'local.txt', 'x\n', 'local')
  assert.equal(currentBranch(upper), 'upper')
  assert.notEqual(sha(upper, 'HEAD'), sha(upper, 'origin/upper'))
})

Given(literal('親ブランチが squash で `main` にマージされ、GitHub が remote の子ブランチを `main` の上に書き換えている'), function (this: CoreWorld) {
  // 前の step がスタックを作成していれば、そのスタックを使う
  squashLowerIntoMain(this.currentStack ?? createStack(this))
  rewriteRemoteUpper(this)
})

Given(literal('GitHub が remote の子ブランチを `main` の上に書き換え、その後にコミット `apply suggestion` が追加されている'), function (this: CoreWorld) {
  squashLowerIntoMain(createStack(this))
  addSuggestion(this, rewriteRemoteUpper(this), 'rewritten:upper')
})

Given(literal('remote の子ブランチにコミット `apply suggestion` が追加されている'), function (this: CoreWorld) {
  const { origin } = createStack(this)
  const clone = this.temporaryDirectory()
  git(clone, ['clone', '-q', '-b', 'upper', origin, '.'])
  addSuggestion(this, clone, 'upper')
})

Given(literal('remote の親ブランチにも、新しいコミットがある'), function (this: CoreWorld) {
  addLowerCommit(this.stack)
  git(this.stack.lower, ['push', '-q', 'origin', 'lower'])
})

Given(literal('子ブランチが `f.txt` の 8 行目を変更し、親ブランチの修正が `f.txt` の 5 行目を変更している'), function (this: CoreWorld) {
  const stack = createStack(this)
  const recordedBase = commitFile(stack.lower, 'f.txt', numbered(), 'L2')
  git(stack.upper, ['rebase', '-q', 'lower'])
  commitFile(stack.upper, 'f.txt', numbered(8, 'upper'), 'U3')
  commitFile(stack.lower, 'f.txt', numbered(5, 'fixed'), 'fix near the upper change')
  git(stack.upper, ['push', '-q', '-f', 'origin', 'lower', 'upper'])
  this.currentStack = { ...stack, recordedBase }
})

Given(literal('`origin` に `lower` がある'), function (this: CoreWorld) {
  assert.equal(sha(createStack(this).origin, 'refs/heads/lower'), this.stack.recordedBase)
})

Given(literal('`origin` に `no-such-branch` が無い'), function (this: CoreWorld) {
  assert.equal(git(createStack(this).origin, ['branch', '--list', 'no-such-branch']), '')
})

Given(literal('`no-such-remote` という名前の remote が無い'), function (this: CoreWorld) {
  assert.equal(git(createStack(this).upper, ['remote']).trim(), 'origin')
})

Then(/^比較の結果が「(同じ|異なる)」になる$/, function (this: CoreWorld, expected: string) {
  assert.equal(resultOf(this), expected === '同じ')
})

Then(literal('子ブランチの先頭が `origin/upper` と同じ SHA になる'), function (this: CoreWorld) {
  assert.equal(resultOf(this), undefined)
  assert.equal(sha(this.stack.upper, 'refs/heads/upper'), sha(this.stack.upper, 'origin/upper'))
})

Then(literal('作業ディレクトリのブランチが `upper` のままになる'), function (this: CoreWorld) {
  assert.equal(currentBranch(this.stack.upper), 'upper')
})

Then(literal('一覧が空になる'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), [])
})

Then(literal('一覧が 1 件になる'), function (this: CoreWorld) {
  // 書き換えられた U3 だけが、手元のコミットと一致しない
  assert.deepEqual(resultOf(this), [sha(this.stack.upper, 'origin/upper')])
})

Then(literal('一覧が `apply suggestion` の 1 件になる'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), [this.suggestion])
})

Then(literal('接続できたことと、`lower` の先頭の SHA を返す'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), { isReachable: true, sha: this.stack.recordedBase })
})

Then(literal('接続できたことを返し、SHA は返さない'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), { isReachable: true, sha: undefined })
})

Then(literal('接続できないことを返す'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), { isReachable: false })
})

Then(literal('fetch が失敗し、git のエラーメッセージに `no-such-remote` が含まれる'), function (this: CoreWorld) {
  assert.partialDeepStrictEqual(resultOf(this), { succeeded: false })
  assert.match(JSON.stringify(resultOf(this)), /"stderr":".*no-such-remote/)
})
