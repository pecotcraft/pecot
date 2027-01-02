import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'

import { mergeBase, resolveCommit } from '../../../../../../libs/workflow-core/src/infra/git.js'
import { commitFile, git, sha } from './git.js'
import { createStack, MISSING_BRANCH } from './stack.js'
import { resultOf, runTool } from './tool.js'
import { coreOf, literal, TOOL_STEP } from './state.js'

Given(literal('SHA を取得するブランチが存在する'), function (this: World) {
  const core = coreOf(this)
  git(createStack(core).upper, ['show-ref', '--verify', '-q', `refs/heads/${core.branch}`])
})

Given(literal('SHA を取得するブランチが存在しない'), function (this: World) {
  const core = coreOf(this)
  core.branch = MISSING_BRANCH
  assert.equal(git(createStack(core).upper, ['branch', '--all', '--list', `*${MISSING_BRANCH}`]), '')
})

Given(literal('子ブランチが、main の先頭のコミットを含む'), function (this: World) {
  const core = coreOf(this)
  git(createStack(core).upper, ['merge-base', '--is-ancestor', 'main', 'upper'])
})

Given(literal('子ブランチと main に、共通のコミットが無い'), function (this: World) {
  const core = coreOf(this)
  const { upper } = createStack(core)
  git(upper, ['switch', '-q', '--orphan', 'orphan'])
  commitFile(upper, 'orphan.txt', 'o\n', 'orphan')
  git(upper, ['switch', '-q', '-C', 'upper'])
})

When(literal('ツールが、ブランチの先頭の SHA を取得する'), TOOL_STEP, async function (this: World) {
  const core = coreOf(this)
  await runTool(core, () => resolveCommit(core.workingDirectory, core.branch))
})

When(literal('ツールが、子ブランチと main の共通の祖先を取得する'), TOOL_STEP, async function (this: World) {
  const core = coreOf(this)
  await runTool(core, () => mergeBase(core.workingDirectory, 'upper', 'main'))
})

Then(literal('ブランチの先頭の SHA が返る'), function (this: World) {
  const core = coreOf(this)
  assert.equal(resultOf(core), sha(core.stack.lower, `refs/heads/${core.branch}`))
})

Then(literal('main の先頭の SHA が返る'), function (this: World) {
  const core = coreOf(this)
  assert.equal(resultOf(core), sha(core.stack.lower, 'refs/heads/main'))
})
