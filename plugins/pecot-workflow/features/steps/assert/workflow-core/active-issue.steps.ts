import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'

import { activeIssueOf } from '../../../../../../libs/workflow-core/src/infra/git.js'
import { createRepository, git } from './git.js'
import { resultOf, runTool } from './tool.js'
import { coreOf, literal, TOOL_STEP } from './state.js'
import type { CoreState } from './state.js'

const ORIGIN = 'https://github.com/owner/repo.git'

interface RepositoryState {
  readonly origin?: string
  // 省略すると、ブランチをチェックアウトしない（detached HEAD）
  readonly branch?: string
}

function repositoryWith(core: CoreState, state: RepositoryState): string {
  const directory = createRepository(core.temporaryDirectory())
  if (state.origin !== undefined) git(directory, ['remote', 'add', 'origin', state.origin])
  git(directory, state.branch === undefined ? ['switch', '-q', '--detach'] : ['switch', '-q', '-C', state.branch])
  return directory
}

// Scenario Outline の「作業ディレクトリの状態」の列の値ごとの、作業ディレクトリ
const DIRECTORIES = new Map<string, (core: CoreState) => string>(Object.entries({
  'remote の URL から、リポジトリの名前を読み取れない': (core: CoreState) => repositoryWith(core, { origin: 'invalid', branch: 'feat/x/387' }),
  'remote が無い': (core: CoreState) => repositoryWith(core, { branch: 'feat/x/387' }),
  '現在のブランチの名前の末尾に、番号が無い': (core: CoreState) => repositoryWith(core, { origin: ORIGIN, branch: 'main' }),
  'ブランチをチェックアウトしていない': (core: CoreState) => repositoryWith(core, { origin: ORIGIN }),
  'Git リポジトリではない': (core: CoreState) => core.temporaryDirectory(),
}))

Given(literal('remote が、リポジトリ owner/repo を指している'), function (this: World) {
  const core = coreOf(this)
  core.directory = repositoryWith(core, { origin: ORIGIN, branch: 'main' })
})

Given(/^現在のブランチが (\S+) になっている$/, function (this: World, branch: string) {
  const core = coreOf(this)
  git(core.workingDirectory, ['switch', '-q', '-c', branch])
})

Given(/^作業ディレクトリが、「(.+)」の状態になっている$/, function (this: World, state: string) {
  const core = coreOf(this)
  const create = DIRECTORIES.get(state)
  assert.ok(create, `作業ディレクトリの状態が一覧に無い: ${state}`)
  core.directory = create(core)
})

When(literal('ツールが、作業中の Issue を取得する'), TOOL_STEP, async function (this: World) {
  const core = coreOf(this)
  await runTool(core, () => activeIssueOf(core.workingDirectory))
})

Then(literal('owner/repo の Issue #387 が返る'), function (this: World) {
  const core = coreOf(this)
  assert.deepEqual(resultOf(core), { repository: { owner: 'owner', repository: 'repo' }, number: 387 })
})

Then(literal('作業中の Issue が「無い」になる'), function (this: World) {
  const core = coreOf(this)
  assert.equal(resultOf(core), undefined)
})
