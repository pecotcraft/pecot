import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'

import { ProjectRootNotFoundError } from '../../../../../../libs/workflow-core/src/domain/errors.js'
import { projectRoot } from '../../../../../../libs/workflow-core/src/infra/paths.js'
import { createRepository } from './git.js'
import { errorOf, resultOf, runTool } from './tool.js'
import { coreOf, literal, TOOL_STEP } from './state.js'
import type { CoreState } from './state.js'

function useRepositoryRoot(core: CoreState): string {
  const repository = createRepository(core.temporaryDirectory())
  core.directory = repository
  core.expectedRoot = repository
  return repository
}

Given(literal('作業ディレクトリが、Git リポジトリのルートになっている'), function (this: World) {
  const core = coreOf(this)
  useRepositoryRoot(core)
})

Given(literal('作業ディレクトリが、Git リポジトリのサブディレクトリになっている'), function (this: World) {
  const core = coreOf(this)
  const subdirectory = path.join(useRepositoryRoot(core), 'a', 'b')
  mkdirSync(subdirectory, { recursive: true })
  core.directory = subdirectory
})

Given(literal('作業ディレクトリが、Git リポジトリではない'), function (this: World) {
  const core = coreOf(this)
  core.directory = core.temporaryDirectory()
})

Given(literal('git のフックの環境が、別の Git リポジトリを指している'), function (this: World) {
  const core = coreOf(this)
  const other = createRepository(core.temporaryDirectory())
  // GIT_DIR だけでは、git は作業ディレクトリをルートとして返し、別のリポジトリを指していることが結果に現れない
  Object.assign(process.env, { GIT_DIR: path.join(other, '.git'), GIT_WORK_TREE: other })
})

Given(literal('CLAUDE_PROJECT_DIR が、別のディレクトリを指している'), function (this: World) {
  const core = coreOf(this)
  core.expectedRoot = core.temporaryDirectory()
  Object.assign(process.env, { CLAUDE_PROJECT_DIR: core.expectedRoot })
})

Given(literal('CLAUDE_PROJECT_DIR が無い'), () => {
  assert.equal(process.env['CLAUDE_PROJECT_DIR'], undefined)
})

When(literal('ツールが、プロジェクトのルートを取得する'), TOOL_STEP, async function (this: World) {
  const core = coreOf(this)
  await runTool(core, () => projectRoot({ cwd: core.workingDirectory }))
})

Then(/^(?:CLAUDE_PROJECT_DIR のディレクトリ|作業ディレクトリの Git リポジトリのルート)が返る$/, function (this: World) {
  const core = coreOf(this)
  assert.equal(resultOf(core), core.expectedRoot)
})

Then(literal('Git リポジトリの中で実行するか、CLAUDE_PROJECT_DIR を設定するよう案内される'), function (this: World) {
  const core = coreOf(this)
  const error = errorOf(core)
  assert.ok(error instanceof ProjectRootNotFoundError, String(error))
  assert.equal(error.message, 'project root not found: run inside a git repository or set the CLAUDE_PROJECT_DIR environment variable')
})
