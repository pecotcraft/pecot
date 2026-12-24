import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import { commitFile, git, sha } from './git.js'
import { createStack } from './stack.js'
import { resultOf } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

Given(literal('ブランチ `lower` がある'), function (this: CoreWorld) {
  createStack(this)
})

Given(/^(?:ブランチ `no-such-branch` が無い|ブランチ `no-such-branch` が存在しない|`origin\/no-such-branch` が存在しない)$/, function (this: CoreWorld) {
  assert.equal(git(createStack(this).upper, ['branch', '--all', '--list', '*no-such-branch']), '')
})

Given(literal('`upper` が `main` の先頭のコミットを含む'), function (this: CoreWorld) {
  git(createStack(this).upper, ['merge-base', '--is-ancestor', 'main', 'upper'])
})

Given(literal('`orphan` が、`main` と共通のコミットを含まない'), function (this: CoreWorld) {
  const { upper } = createStack(this)
  git(upper, ['switch', '-q', '--orphan', 'orphan'])
  commitFile(upper, 'orphan.txt', 'o\n', 'orphan')
})

Then(/^`(lower|main)` の先頭の SHA になる$/, function (this: CoreWorld, branch: string) {
  assert.equal(resultOf(this), sha(this.stack.lower, `refs/heads/${branch}`))
})
