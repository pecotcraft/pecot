/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { commitFile, git, doesGitSucceed, REPOSITORY } from './world.ts'

function source(world: CiWorld): string {
  return path.join(world.directory, 'source')
}

function clone(world: CiWorld): string {
  return path.join(world.directory, 'clone')
}

// doc string の行を、clone の中に置いたスクリプトか git として、上から順に実行する
function start(world: CiWorld, commands: string): void {
  const repository = clone(world)
  for (const line of commands.trim().split('\n')) {
    const [command = '', ...arguments_] = line.trim().split(' ')
    if (command === 'git') {
      commitFile(source(world), 'main2.txt', 'main2', 'main2')
      git(source(world), ['switch', '-q', 'pages-store'])
      commitFile(source(world), 'store2.txt', 'store2', 'store2')
      git(source(world), ['switch', '-q', 'main'])
      world.run('git', arguments_, repository)
    }
    else {
      // 引数を渡さないので、スクリプトは自分を含むリポジトリを対象にする
      world.run('bash', [path.join(repository, command)], world.directory)
    }
    assert.equal(world.last.status, 0, world.last.stderr)
  }
}

function placeScript(repository: string): void {
  mkdirSync(path.join(repository, '.devcontainer'), { recursive: true })
  copyFileSync(path.join(REPOSITORY, '.devcontainer/exclude-pages-store.sh'), path.join(repository, '.devcontainer/exclude-pages-store.sh'))
}

Given('clone に、origin の `pages-store` を追跡する ref がある', function (this: CiWorld) {
  const origin = source(this)
  mkdirSync(origin)
  git(origin, ['init', '-q', '-b', 'main'])
  commitFile(origin, 'main.txt', 'main', 'main')
  git(origin, ['switch', '-q', '--orphan', 'pages-store'])
  commitFile(origin, 'store.txt', 'store', 'store')
  git(origin, ['switch', '-q', 'main'])
  git(this.directory, ['clone', '-q', origin, clone(this)])
  placeScript(clone(this))
  assert.ok(doesGitSucceed(clone(this), ['show-ref', '--verify', '--quiet', 'refs/remotes/origin/pages-store']))
})

Given('リポジトリに、remote の `origin` が無い', function (this: CiWorld) {
  mkdirSync(clone(this))
  git(clone(this), ['init', '-q', '-b', 'main'])
  placeScript(clone(this))
})

When('開発コンテナが 2 回起動し、その後に開発者が `git fetch --prune` を実行する', function (this: CiWorld, commands: string) {
  start(this, commands)
})

When('開発コンテナが起動する', function (this: CiWorld, commands: string) {
  start(this, commands)
})

Then('`refs\\/remotes\\/origin\\/pages-store` が無い', function (this: CiWorld) {
  assert.deepEqual(
    git(clone(this), ['for-each-ref', '--format=%(refname)', 'refs/remotes']).split('\n'),
    ['refs/remotes/origin/HEAD', 'refs/remotes/origin/main'],
  )
})

Then('`origin\\/main` が、origin の main の新しい commit になる', function (this: CiWorld) {
  assert.equal(git(clone(this), ['rev-parse', 'origin/main']), git(source(this), ['rev-parse', 'main']))
})

Then('終了コード 0 で終了し、`remote` の設定が追加されない', function (this: CiWorld) {
  const remotes = this.run('git', ['config', '--get-regexp', String.raw`^remote\.`], clone(this))
  assert.deepEqual({ status: remotes.status, output: remotes.stdout }, { status: 1, output: '' })
})
