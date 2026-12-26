/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { commitFile, DOUBLES, git, doesGitSucceed, literal, record, REPOSITORY, runScript, writeFile } from './world.ts'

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

// --- dev-container.sh ---

function workspace(world: CiWorld): string {
  return path.join(world.directory, 'workspace')
}

function toolCalls(world: CiWorld): string[] {
  const log = path.join(world.directory, 'container-tools.log')
  return existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(line => line !== '') : []
}

Given(literal('PR が `.devcontainer/Dockerfile` を変更している'), function (this: CiWorld) {
  const directory = workspace(this)
  git(this.directory, ['init', '-q', '-b', 'main', directory])
  commitFile(directory, '.devcontainer/devcontainer.json', '{"build": {"dockerfile": "Dockerfile"}}\n', 'main')
  commitFile(directory, '.devcontainer/Dockerfile', 'FROM base:1\n', 'main')
  git(directory, ['switch', '-q', '-c', 'topic'])
  commitFile(directory, '.devcontainer/Dockerfile', 'FROM base:2\n', 'topic')
})

Given('変更後の定義のイメージが、レジストリに無い', function (this: CiWorld) {
  // docker pull が失敗するテストダブルを、docker・devcontainer・sudo の名前で置く
  const bin = this.subdirectory('container-tools')
  for (const name of ['docker', 'devcontainer', 'sudo']) symlinkSync(path.join(DOUBLES, 'container-tool.sh'), path.join(bin, name))
  this.prependPath(bin)
})

When(literal('`ci.yml` が、PR のテストスイートの job を開始する'), function (this: CiWorld, command: string) {
  const script = readFileSync(path.join(REPOSITORY, 'libs/ci/bin/dev-container.sh'), 'utf8')
  const output = path.join(this.directory, 'github-output.txt')
  writeFile(output, '')
  runScript(this, command, workspace(this), {
    GITHUB_WORKSPACE: workspace(this),
    RUNNER_TEMP: this.subdirectory('runner'),
    GITHUB_OUTPUT: output,
    PECOT_CI_IMAGE_REPO: 'registry.example/image',
    CONTAINER_TOOL_LOG: path.join(this.directory, 'container-tools.log'),
    // devcontainer の CLI を導入済みにする
    DEVCONTAINER_CLI_VERSION: /^CLI_VERSION=(.+)$/m.exec(script)?.[1] ?? '',
  })
})

Then(literal('PR の `.devcontainer/` から build したイメージ `pecot-ci-local` で、テストが実行される'), function (this: CiWorld) {
  const override = path.join(this.directory, 'runner/pecot-dc/override/devcontainer.json')
  const calls = toolCalls(this)
  const ups = calls.filter(call => call.startsWith('devcontainer up'))
  const image: unknown = existsSync(override) ? JSON.parse(readFileSync(override, 'utf8')) : {}
  assert.deepEqual(
    {
      status: this.last.status,
      built: calls.filter(call => call.startsWith('devcontainer build')),
      started: ups.map(call => call.includes(`--override-config ${override}`)),
      image: record(image)['image'],
    },
    {
      status: 0,
      built: [`devcontainer build --workspace-folder ${workspace(this)} --image-name pecot-ci-local --cache-from registry.example/image:latest`],
      started: [true],
      image: 'pecot-ci-local',
    },
    this.last.stdout + this.last.stderr,
  )
})
