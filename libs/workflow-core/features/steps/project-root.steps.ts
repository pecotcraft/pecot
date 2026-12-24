import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then } from '@cucumber/cucumber'

import { ProjectRootNotFoundError } from '../../src/domain/errors.js'
import { createRepository } from './git.js'
import { errorOf, resultOf } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

function useRepositoryRoot(world: CoreWorld): string {
  const repository = createRepository(world.temporaryDirectory())
  world.directories = [repository]
  world.expectedRoot = repository
  return repository
}

Given(literal('作業ディレクトリが Git リポジトリのルートになっている'), function (this: CoreWorld) {
  useRepositoryRoot(this)
})

Given(literal('作業ディレクトリが Git リポジトリのサブディレクトリになっている'), function (this: CoreWorld) {
  const subdirectory = path.join(useRepositoryRoot(this), 'a', 'b')
  mkdirSync(subdirectory, { recursive: true })
  this.directories = [subdirectory]
})

Given(literal('作業ディレクトリが Git リポジトリのルートで、`GIT_DIR` が別の場所を指している'), function (this: CoreWorld) {
  useRepositoryRoot(this)
  const other = createRepository(this.temporaryDirectory())
  Object.assign(process.env, { GIT_DIR: path.join(other, '.git') })
})

Given(literal('作業ディレクトリが Git リポジトリでない'), function (this: CoreWorld) {
  this.directories = [this.temporaryDirectory()]
})

Given(literal('`CLAUDE_PROJECT_DIR` が別のディレクトリを指している'), function (this: CoreWorld) {
  this.expectedRoot = this.temporaryDirectory()
  Object.assign(process.env, { CLAUDE_PROJECT_DIR: this.expectedRoot })
})

Given(literal('`CLAUDE_PROJECT_DIR` が無い'), () => {
  assert.equal(process.env['CLAUDE_PROJECT_DIR'], undefined)
})

Then(/^(?:`CLAUDE_PROJECT_DIR` のディレクトリになる|その Git リポジトリのルートになる|作業ディレクトリの Git リポジトリのルートになる)$/, function (this: CoreWorld) {
  assert.equal(resultOf(this), this.expectedRoot)
})

Then(literal('エラーメッセージが次のとおりになる'), function (this: CoreWorld, message: string) {
  const error = errorOf(this)
  assert.ok(error instanceof ProjectRootNotFoundError, String(error))
  assert.equal(error.message, message)
})
