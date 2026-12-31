import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import { mergeBase, resolveCommit } from '../../src/infra/git.js'
import { commitFile, git, sha } from './git.js'
import { createStack, MISSING_BRANCH } from './stack.js'
import { resultOf, runTool } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

Given(literal('SHA を取得するブランチが存在する'), function (this: CoreWorld) {
  git(createStack(this).upper, ['show-ref', '--verify', '-q', `refs/heads/${this.branch}`])
})

Given(literal('SHA を取得するブランチが存在しない'), function (this: CoreWorld) {
  this.branch = MISSING_BRANCH
  assert.equal(git(createStack(this).upper, ['branch', '--all', '--list', `*${MISSING_BRANCH}`]), '')
})

Given(literal('子ブランチが、main の先頭のコミットを含む'), function (this: CoreWorld) {
  git(createStack(this).upper, ['merge-base', '--is-ancestor', 'main', 'upper'])
})

Given(literal('子ブランチと main に、共通のコミットが無い'), function (this: CoreWorld) {
  const { upper } = createStack(this)
  git(upper, ['switch', '-q', '--orphan', 'orphan'])
  commitFile(upper, 'orphan.txt', 'o\n', 'orphan')
  git(upper, ['switch', '-q', '-C', 'upper'])
})

When(literal('ツールが、ブランチの先頭の SHA を取得する'), async function (this: CoreWorld) {
  await runTool(this, () => resolveCommit(this.workingDirectory, this.branch))
})

When(literal('ツールが、子ブランチと main の共通の祖先を取得する'), async function (this: CoreWorld) {
  await runTool(this, () => mergeBase(this.workingDirectory, 'upper', 'main'))
})

Then(literal('ブランチの先頭の SHA が返る'), function (this: CoreWorld) {
  assert.equal(resultOf(this), sha(this.stack.lower, `refs/heads/${this.branch}`))
})

Then(literal('main の先頭の SHA が返る'), function (this: CoreWorld) {
  assert.equal(resultOf(this), sha(this.stack.lower, 'refs/heads/main'))
})
