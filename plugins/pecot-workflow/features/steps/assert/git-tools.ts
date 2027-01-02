import assert from 'node:assert/strict'

import { Given, type World } from '@cucumber/cucumber'

import { baseEnvironment } from '../../../cli/tests/parity/setup.js'
import type { Sandbox } from '../../../cli/tests/parity/setup.js'

import { stateOf as commonStateOf } from './common-tools-world.js'
import { BRANCH, createRepository, git, writeProjectConfig } from './git-tools-sandbox.js'

const SANDBOXES = new WeakMap<World, Sandbox>()

function sandboxOf(world: World): Sandbox {
  const sandbox = SANDBOXES.get(world)
  if (sandbox === undefined) throw new Error('作業リポジトリがありません')
  return sandbox
}

// github.com のリポジトリの clone。pr_check の呼び出しと確認は、work-branches.ts と同じ step を使う

Given('GitHub.com にある `acme\\/demo` の clone で、開発ブランチが `main` に設定されている', function (this: World) {
  const sandbox = createRepository(this)
  SANDBOXES.set(this, sandbox)
  writeProjectConfig(sandbox)
  commonStateOf(this).server = { cwd: sandbox.repositoryDirectory, environment: baseEnvironment(sandbox) }
})

Given(/^clone に、`(https:[^`]+)` を指す remote `(\w+)` がある$/u, function (this: World, url: string, name: string) {
  git(sandboxOf(this), ['remote', 'add', name, url])
})

Given('clone に、`octocat` のリポジトリを指す remote が無い', function (this: World) {
  git(sandboxOf(this), ['remote', 'add', 'local', '/srv/git/x.git'])
  assert.doesNotMatch(git(sandboxOf(this), ['remote', '-v']), /octocat/u)
})

Given('ブランチ `feat\\/demo\\/12` が、どの remote にも push されていない', function (this: World) {
  git(sandboxOf(this), ['branch', BRANCH])
  assert.equal(git(sandboxOf(this), ['for-each-ref', `refs/remotes/*/${BRANCH}`]), '')
})
