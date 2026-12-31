import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'

import { ProjectRootNotFoundError } from '../../src/domain/errors.js'
import { projectRoot } from '../../src/infra/paths.js'
import { createRepository } from './git.js'
import { errorOf, resultOf, runTool } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

function useRepositoryRoot(world: CoreWorld): string {
  const repository = createRepository(world.temporaryDirectory())
  world.directory = repository
  world.expectedRoot = repository
  return repository
}

Given(literal('作業ディレクトリが、Git リポジトリのルートになっている'), function (this: CoreWorld) {
  useRepositoryRoot(this)
})

Given(literal('作業ディレクトリが、Git リポジトリのサブディレクトリになっている'), function (this: CoreWorld) {
  const subdirectory = path.join(useRepositoryRoot(this), 'a', 'b')
  mkdirSync(subdirectory, { recursive: true })
  this.directory = subdirectory
})

Given(literal('作業ディレクトリが、Git リポジトリではない'), function (this: CoreWorld) {
  this.directory = this.temporaryDirectory()
})

Given(literal('git のフックの環境が、別の Git リポジトリを指している'), function (this: CoreWorld) {
  const other = createRepository(this.temporaryDirectory())
  // GIT_DIR だけでは、git は作業ディレクトリをルートとして返し、別のリポジトリを指していることが結果に現れない
  Object.assign(process.env, { GIT_DIR: path.join(other, '.git'), GIT_WORK_TREE: other })
})

Given(literal('CLAUDE_PROJECT_DIR が、別のディレクトリを指している'), function (this: CoreWorld) {
  this.expectedRoot = this.temporaryDirectory()
  Object.assign(process.env, { CLAUDE_PROJECT_DIR: this.expectedRoot })
})

Given(literal('CLAUDE_PROJECT_DIR が無い'), () => {
  assert.equal(process.env['CLAUDE_PROJECT_DIR'], undefined)
})

When(literal('ツールが、プロジェクトのルートを取得する'), async function (this: CoreWorld) {
  await runTool(this, () => projectRoot({ cwd: this.workingDirectory }))
})

Then(/^(?:CLAUDE_PROJECT_DIR のディレクトリ|作業ディレクトリの Git リポジトリのルート)が返る$/, function (this: CoreWorld) {
  assert.equal(resultOf(this), this.expectedRoot)
})

Then(literal('Git リポジトリの中で実行するか、CLAUDE_PROJECT_DIR を設定するよう案内される'), function (this: CoreWorld) {
  const error = errorOf(this)
  assert.ok(error instanceof ProjectRootNotFoundError, String(error))
  assert.equal(error.message, 'project root not found: run inside a git repository or set the CLAUDE_PROJECT_DIR environment variable')
})
