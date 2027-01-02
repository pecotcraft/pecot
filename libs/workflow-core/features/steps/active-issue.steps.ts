import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import { activeIssueFromBranch } from '../../src/domain/branch-name.js'
import { gitCurrentBranch, primaryRemoteRepository } from '../../src/infra/git.js'
import { createRepository, git } from './git.js'
import { resultOf, runTool } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

const ORIGIN = 'https://github.com/owner/repo.git'

interface RepositoryState {
  readonly origin?: string
  // 省略すると、ブランチをチェックアウトしない（detached HEAD）
  readonly branch?: string
}

function repositoryWith(world: CoreWorld, state: RepositoryState): string {
  const directory = createRepository(world.temporaryDirectory())
  if (state.origin !== undefined) git(directory, ['remote', 'add', 'origin', state.origin])
  git(directory, state.branch === undefined ? ['switch', '-q', '--detach'] : ['switch', '-q', '-C', state.branch])
  return directory
}

// Scenario Outline の「作業ディレクトリの状態」の列の値ごとの、作業ディレクトリ
const DIRECTORIES = new Map<string, (world: CoreWorld) => string>(Object.entries({
  'remote の URL から、リポジトリの名前を読み取れない': (world: CoreWorld) => repositoryWith(world, { origin: 'invalid', branch: 'feat/x/387' }),
  'remote が無い': (world: CoreWorld) => repositoryWith(world, { branch: 'feat/x/387' }),
  '現在のブランチの名前の末尾に、番号が無い': (world: CoreWorld) => repositoryWith(world, { origin: ORIGIN, branch: 'main' }),
  'ブランチをチェックアウトしていない': (world: CoreWorld) => repositoryWith(world, { origin: ORIGIN }),
  'Git リポジトリではない': (world: CoreWorld) => world.temporaryDirectory(),
}))

Given(literal('remote が、リポジトリ owner/repo を指している'), function (this: CoreWorld) {
  this.directory = repositoryWith(this, { origin: ORIGIN, branch: 'main' })
})

Given(/^現在のブランチが (\S+) になっている$/, function (this: CoreWorld, branch: string) {
  git(this.workingDirectory, ['switch', '-q', '-c', branch])
})

Given(/^作業ディレクトリが、「(.+)」の状態になっている$/, function (this: CoreWorld, state: string) {
  const create = DIRECTORIES.get(state)
  assert.ok(create, `作業ディレクトリの状態が一覧に無い: ${state}`)
  this.directory = create(this)
})

When(literal('ツールが、作業中の Issue を取得する'), async function (this: CoreWorld) {
  const directory = this.workingDirectory
  await runTool(this, () => activeIssueFromBranch(primaryRemoteRepository(directory), gitCurrentBranch(directory)))
})

Then(literal('owner/repo の Issue #387 が返る'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), { repository: { owner: 'owner', repository: 'repo' }, number: 387 })
})

Then(literal('作業中の Issue が「無い」になる'), function (this: CoreWorld) {
  assert.equal(resultOf(this), undefined)
})
