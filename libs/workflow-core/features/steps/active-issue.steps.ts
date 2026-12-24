import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import { createRepository, git } from './git.js'
import { resultOf } from './tool.js'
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

const DIRECTORIES = new Map<string, (world: CoreWorld) => string>(Object.entries({
  'origin の URL が invalid で、現在のブランチが feat/x/387 の Git リポジトリ': (world: CoreWorld) => repositoryWith(world, { origin: 'invalid', branch: 'feat/x/387' }),
  'remote が無く、現在のブランチが feat/x/387 の Git リポジトリ': (world: CoreWorld) => repositoryWith(world, { branch: 'feat/x/387' }),
  'origin があり、現在のブランチが main の Git リポジトリ': (world: CoreWorld) => repositoryWith(world, { origin: ORIGIN, branch: 'main' }),
  'origin があり、ブランチをチェックアウトしていない（detached HEAD）Git リポジトリ': (world: CoreWorld) => repositoryWith(world, { origin: ORIGIN }),
  'Git リポジトリでないディレクトリ': (world: CoreWorld) => world.temporaryDirectory(),
}))

Given(/^`origin` の URL が `(.+)` になっている$/, function (this: CoreWorld, url: string) {
  this.directories = [repositoryWith(this, { origin: url, branch: 'main' })]
})

Given(/^現在のブランチが `(.+)` になっている$/, function (this: CoreWorld, branch: string) {
  const [directory] = this.directories
  assert.ok(directory, 'Git リポジトリを作成する Given の step が実行されていない')
  git(directory, ['switch', '-q', '-c', branch])
})

Given(literal('作業ディレクトリが次のどれかになっている'), function (this: CoreWorld, documentString: string) {
  this.directories = documentString.split('\n').map((line) => {
    const create = DIRECTORIES.get(line)
    assert.ok(create, `作業ディレクトリの作成の方法が無い: ${line}`)
    return create(this)
  })
})

Then(literal('作業中の Issue が `owner/repo` の 387 番になる'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), { repository: { owner: 'owner', repository: 'repo' }, number: 387 })
})

Then(literal('どの作業ディレクトリでも、作業中の Issue が「無い」になる'), function (this: CoreWorld) {
  assert.equal(this.outcomes.length, this.directories.length)
  assert.deepEqual(this.outcomes, this.directories.map(() => ({ value: undefined })))
})
