import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'

import { fetchRemote, hasSameTree, remoteBranchHead, remoteOnlyChanges, resetHardTo } from '../../../../../../libs/workflow-core/src/infra/git.js'
import { commitFile, git, sha } from './git.js'
import { addLowerCommit, createStack, MISSING_BRANCH, MISSING_REMOTE, rewriteRemoteUpper } from './stack.js'
import { resultOf, runTool } from './tool.js'
import { coreOf, literal, TOOL_STEP } from './state.js'

// 1〜20 の行のファイル。line の行だけを content に置き換える
function numbered(line = 0, content = ''): string {
  return Array.from({ length: 20 }, (_, index) => `${index + 1 === line ? content : String(index + 1)}\n`).join('')
}

Given(literal('手元の子ブランチの先頭が、remote の子ブランチの先頭と異なる'), function (this: World) {
  const core = coreOf(this)
  const { upper } = createStack(core)
  commitFile(upper, 'local.txt', 'x\n', 'local')
  assert.notEqual(sha(upper, 'HEAD'), sha(upper, 'origin/upper'))
})

Given(literal('GitHub が、remote の子ブランチを main の上に書き換えている'), function (this: World) {
  const core = coreOf(this)
  rewriteRemoteUpper(core)
})

Given(literal('remote の子ブランチに、レビューの提案を適用したコミットが追加されている'), function (this: World) {
  const core = coreOf(this)
  // 前の step がスタックを作成していれば、そのスタックを使う
  const { origin } = core.currentStack ?? createStack(core)
  const clone = core.temporaryDirectory()
  git(clone, ['clone', '-q', '-b', 'upper', origin, '.'])
  core.suggestion = commitFile(clone, 'suggestion.txt', 's\n', 'apply suggestion')
  git(clone, ['push', '-q', 'origin', 'upper'])
})

Given(literal('remote の親ブランチにも、新しいコミットがある'), function (this: World) {
  const core = coreOf(this)
  addLowerCommit(core.stack)
  git(core.stack.lower, ['push', '-q', 'origin', 'lower'])
})

Given(literal('子ブランチがファイルの 8 行目を、親ブランチの修正が同じファイルの 5 行目を変更している'), function (this: World) {
  const core = coreOf(this)
  const stack = createStack(core)
  const recordedBase = commitFile(stack.lower, 'f.txt', numbered(), 'L2')
  git(stack.upper, ['rebase', '-q', 'lower'])
  commitFile(stack.upper, 'f.txt', numbered(8, 'upper'), 'U3')
  commitFile(stack.lower, 'f.txt', numbered(5, 'fixed'), 'fix near the upper change')
  git(stack.upper, ['push', '-q', '-f', 'origin', 'lower', 'upper'])
  core.currentStack = { ...stack, recordedBase }
})

Given(literal('ツールが、remote から fetch している'), async function (this: World) {
  const core = coreOf(this)
  const fetched = await fetchRemote(core.stack.upper, 'origin')
  assert.equal(fetched.succeeded, true, fetched.stderr)
})

Given(literal('先頭を確認するブランチが、remote にある'), function (this: World) {
  const core = coreOf(this)
  assert.equal(sha(createStack(core).origin, `refs/heads/${core.branch}`), core.stack.recordedBase)
})

Given(literal('先頭を確認するブランチが、remote に無い'), function (this: World) {
  const core = coreOf(this)
  core.branch = MISSING_BRANCH
  assert.equal(git(createStack(core).origin, ['branch', '--list', MISSING_BRANCH]), '')
})

Given(literal('比較する remote のブランチが存在しない'), function (this: World) {
  const core = coreOf(this)
  assert.equal(git(createStack(core).upper, ['branch', '--all', '--list', `*${MISSING_BRANCH}`]), '')
})

Given(/^(?:ツールが、remote に接続できない|fetch する remote が存在しない)$/, function (this: World) {
  const core = coreOf(this)
  core.remote = MISSING_REMOTE
  assert.equal(git(createStack(core).upper, ['remote']).trim(), 'origin')
})

When(literal('ツールが、remote のブランチの先頭を確認する'), TOOL_STEP, async function (this: World) {
  const core = coreOf(this)
  await runTool(core, async () => await remoteBranchHead(core.workingDirectory, core.remote, core.branch))
})

When(literal('ツールが、remote から fetch する'), TOOL_STEP, async function (this: World) {
  const core = coreOf(this)
  await runTool(core, async () => await fetchRemote(core.workingDirectory, core.remote))
})

When(literal('ツールが、子ブランチを、存在しない remote のブランチと比較する'), TOOL_STEP, async function (this: World) {
  const core = coreOf(this)
  await runTool(core, () => hasSameTree(core.stack.upper, 'HEAD', `origin/${MISSING_BRANCH}`))
})

When(literal('ツールが、手元の子ブランチを remote の子ブランチに一致させる'), TOOL_STEP, async function (this: World) {
  const core = coreOf(this)
  await runTool(core, () => {
    resetHardTo(core.stack.upper, 'origin/upper')
  })
})

When(literal('ツールが、remote の子ブランチにだけあるコミットの一覧を取得する'), TOOL_STEP, async function (this: World) {
  const core = coreOf(this)
  const { upper, recordedBase } = core.stack
  await runTool(core, () => remoteOnlyChanges(upper, 'upper', 'origin/upper', [recordedBase, core.excludedBase]))
})

Then(literal('手元の子ブランチの先頭が、remote の子ブランチと同じコミットになる'), function (this: World) {
  const core = coreOf(this)
  assert.equal(resultOf(core), undefined)
  assert.equal(sha(core.stack.upper, 'refs/heads/upper'), sha(core.stack.upper, 'origin/upper'))
})

Then(literal('一覧が空になる'), function (this: World) {
  const core = coreOf(this)
  assert.deepEqual(resultOf(core), [])
})

Then(literal('一覧が、GitHub が書き換えたコミットの 1 件になる'), function (this: World) {
  const core = coreOf(this)
  // 書き換えられた U3 だけが、手元のコミットと一致しない
  assert.deepEqual(resultOf(core), [sha(core.stack.upper, 'origin/upper')])
})

Then(literal('一覧が、レビューの提案を適用したコミットの 1 件になる'), function (this: World) {
  const core = coreOf(this)
  assert.deepEqual(resultOf(core), [core.suggestion])
})

Then(literal('remote に接続できたことと、先頭の SHA が返る'), function (this: World) {
  const core = coreOf(this)
  assert.deepEqual(resultOf(core), { isReachable: true, sha: core.stack.recordedBase })
})

Then(literal('remote に接続できたことだけが返る'), function (this: World) {
  const core = coreOf(this)
  assert.deepEqual(resultOf(core), { isReachable: true, sha: undefined })
})

Then(literal('remote に接続できないことが返る'), function (this: World) {
  const core = coreOf(this)
  assert.deepEqual(resultOf(core), { isReachable: false })
})

Then(literal('fetch が失敗する'), function (this: World) {
  const core = coreOf(this)
  assert.partialDeepStrictEqual(resultOf(core), { succeeded: false })
})
