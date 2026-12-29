/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { commitFile, DOUBLES, git, doesGitSucceed, gitCalls, literal, record, REPOSITORY, respondGit, runScript, text, workflowStep, writeExecutable, writeFile } from './world.ts'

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

const EXCLUDE = '^refs/heads/pages-store'
const TRACKING = 'refs/remotes/origin/pages-store'

Given('clone の `remote.origin.fetch` に、`pages-store` を除外する設定が無い', function (this: CiWorld) {
  const repository = clone(this)
  placeScript(repository)
  respondGit(this, {
    [`-C ${repository} remote get-url origin`]: [{ stdout: 'https://github.com/acme-labs/example-repo.git\n' }],
    [`-C ${repository} config --get --fixed-value remote.origin.fetch ${EXCLUDE}`]: [{ status: 1 }],
    [`-C ${repository} config --add remote.origin.fetch ${EXCLUDE}`]: [{}],
  })
})

Given(literal('clone に、`refs/remotes/origin/pages-store` がある'), function (this: CiWorld) {
  respondGit(this, {
    [`-C ${clone(this)} show-ref --verify --quiet ${TRACKING}`]: [{}],
    [`-C ${clone(this)} update-ref -d ${TRACKING}`]: [{}],
  })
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

Then(literal('`remote.origin.fetch` に `^refs/heads/pages-store` が追加される'), function (this: CiWorld) {
  assert.deepEqual(gitCalls(this).filter(line => line.includes(' config --add ')), [`-C ${clone(this)} config --add remote.origin.fetch ${EXCLUDE}`])
})

Then(literal('`refs/remotes/origin/pages-store` が削除される'), function (this: CiWorld) {
  assert.deepEqual(gitCalls(this).filter(line => line.includes(' update-ref ')), [`-C ${clone(this)} update-ref -d ${TRACKING}`])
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

// --- devcontainer-image.yml ---

// `.devcontainer/` の定義のあるリポジトリと、定義のイメージが公開されているレジストリを用意する
function publishedDefinition(world: CiWorld): void {
  const directory = workspace(world)
  git(world.directory, ['init', '-q', '-b', 'main', directory])
  commitFile(directory, '.devcontainer/devcontainer.json', '{"build": {"dockerfile": "Dockerfile"}}\n', 'main')
  commitFile(directory, '.devcontainer/Dockerfile', 'FROM base:1\n', 'main')
  // docker buildx imagetools inspect が成功するテストダブルを、docker・devcontainer の名前で置く
  const bin = world.subdirectory('container-tools')
  for (const name of ['docker', 'devcontainer']) symlinkSync(path.join(DOUBLES, 'container-tool.sh'), path.join(bin, name))
  world.prependPath(bin)
}

const PUBLISHED = [
  'ブランチの `.devcontainer/` の定義のイメージが、レジストリに公開されている',
  'main の `.devcontainer/` の定義のイメージが、レジストリに公開されている',
  'PR が、`.devcontainer/Dockerfile` を変更している',
]
for (const step of PUBLISHED) {
  Given(literal(step), function (this: CiWorld) {
    publishedDefinition(this)
  })
}

const IMAGE_EVENTS = [
  '開発者が、そのブランチで `devcontainer-image.yml` を起動する',
  '`.devcontainer/` を変更する PR が、main にマージされる',
  '開発者が、その PR を作成する',
]
for (const step of IMAGE_EVENTS) {
  // doc string のイベントの名前と ref で、ワークフローが選択する job の、イメージを build する step を実行する
  When(literal(step), function (this: CiWorld, variables: string) {
    const event = new Map(variables.trim().split(' ').map((pair): [string, string] => {
      const [key = '', value = ''] = pair.split('=', 2)
      return [key, value]
    }))
    const name = event.get('GITHUB_EVENT_NAME') ?? ''
    const [job, title] = name === 'pull_request' ? ['build', 'Build image'] : ['publish', 'Build and push image']
    const build = workflowStep('devcontainer-image.yml', job, title)
    this.run('bash', ['-eo', 'pipefail', '-c', text(build['run'])], REPOSITORY, {
      ...Object.fromEntries(event),
      PECOT_CI_IMAGE_REPO: text(record(build['env'])['PECOT_CI_IMAGE_REPO']),
      NO_CACHE: String(name === 'schedule'),
      GITHUB_WORKSPACE: workspace(this),
      RUNNER_TEMP: this.subdirectory('runner'),
      CONTAINER_TOOL_LOG: path.join(this.directory, 'container-tools.log'),
    })
  })
}

function builds(world: CiWorld): string[] {
  return toolCalls(world).filter(call => call.startsWith('devcontainer build'))
}

Then('イメージは build されない', function (this: CiWorld) {
  assert.deepEqual({ status: this.last.status, builds: builds(this) }, { status: 0, builds: [] }, this.last.stdout + this.last.stderr)
})

Then('イメージが build され、定義のタグと `latest` のタグで公開される', function (this: CiWorld) {
  const repository = 'ghcr.io/pecotcraft/pecot-devcontainer'
  const names = builds(this).map(call => call.matchAll(/--image-name (\S+)/g).map(match => match[1]?.replace(/:def-[0-9a-f]{40}$/, ':def-<key>')).toArray())
  const outputs = builds(this).map(call => call.includes('--output type=registry'))
  assert.deepEqual(
    { status: this.last.status, names, outputs },
    { status: 0, names: [[`${repository}:def-<key>`, `${repository}:latest`]], outputs: [true] },
    this.last.stdout + this.last.stderr,
  )
})

Then('イメージが build される', function (this: CiWorld) {
  assert.deepEqual({ status: this.last.status, builds: builds(this).length }, { status: 0, builds: 1 }, this.last.stdout + this.last.stderr)
})

Then('イメージは、レジストリに公開されない', function (this: CiWorld) {
  const published = toolCalls(this).filter(call => call.includes('--output type=registry') || call.startsWith('docker push'))
  assert.deepEqual(published, [])
})

// --- actionlint の feature ---

Given('取得した actionlint のファイルの checksum が、定義の値と異なる', function (this: CiWorld) {
  const arch = execFileSync('dpkg', ['--print-architecture'], { encoding: 'utf8' }).trim()
  const release = this.subdirectory('actionlint-release/v1.0.0')
  const asset = `actionlint_1.0.0_linux_${arch}.tar.gz`
  writeExecutable(path.join(release, 'actionlint'), '#!/bin/sh\n')
  execFileSync('tar', ['-czf', asset, 'actionlint'], { cwd: release })
  writeFile(path.join(release, 'actionlint_1.0.0_checksums.txt'), `${'0'.repeat(64)}  ${asset}\n`)
})

When('開発者が、開発コンテナのイメージを build する', function (this: CiWorld, command: string) {
  runScript(this, command, this.directory, {
    VERSION: '1.0.0',
    ACTIONLINT_DOWNLOAD_BASE: `file://${path.join(this.directory, 'actionlint-release')}`,
    ACTIONLINT_INSTALL_DIR: this.subdirectory('actionlint-bin'),
  })
})

Then('build が失敗する', function (this: CiWorld) {
  assert.match(this.last.stderr + this.last.stdout, /actionlint_1\.0\.0_linux_\w+\.tar\.gz: FAILED/)
  assert.notEqual(this.last.status, 0)
})

Then('actionlint は、イメージに配置されない', function (this: CiWorld) {
  assert.equal(existsSync(path.join(this.directory, 'actionlint-bin/actionlint')), false)
})

// --- 開発コンテナの作成 ---

Given('リポジトリに、`core.hooksPath` の設定が無い', function (this: CiWorld) {
  const repository = clone(this)
  git(this.directory, ['init', '-q', '-b', 'main', repository])
  for (const script of ['post-create.sh', 'install-git-hooks.sh']) {
    mkdirSync(path.join(repository, '.devcontainer'), { recursive: true })
    copyFileSync(path.join(REPOSITORY, '.devcontainer', script), path.join(repository, '.devcontainer', script))
  }
  mkdirSync(path.join(repository, 'plugins/pecot-visual'), { recursive: true })
  writeFile(path.join(repository, 'setup.sh'), 'exit 0\n')
  // uv・pre-commit・pnpm は、呼び出しを記録するテストダブルにする
  const bin = this.subdirectory('tools')
  for (const name of ['uv', 'pre-commit', 'pnpm']) symlinkSync(path.join(DOUBLES, 'record-call.sh'), path.join(bin, name))
  this.prependPath(bin)
  assert.equal(doesGitSucceed(repository, ['config', '--get', 'core.hooksPath']), false)
})

When('開発者が、開発コンテナを作成する', function (this: CiWorld, command: string) {
  const [program = '', script = ''] = command.trim().split(' ', 2)
  this.run(program, [path.join(clone(this), script)], this.directory, { CI: '', RECORD_CALL_LOG: path.join(this.directory, 'calls.log') })
})

Then('`pre-commit`・`commit-msg`・`pre-push` の hook が、リポジトリに導入される', function (this: CiWorld) {
  const log = path.join(this.directory, 'calls.log')
  const calls = existsSync(log) ? readFileSync(log, 'utf8').split('\n') : []
  const installs = calls.filter(call => call.startsWith('pre-commit ')).map(call => call.replace(/ \[plugins=.*$/, ''))
  assert.deepEqual(
    { status: this.last.status, installs },
    { status: 0, installs: [`pre-commit install --allow-missing-config -t pre-commit -t commit-msg -t pre-push [cwd=${clone(this)}]`] },
    this.last.stdout + this.last.stderr,
  )
})
