/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { commitFile, DOUBLES, git, doesGitSucceed, gitCalls, record, REPOSITORY, respondGit, runScript, text, workflowStep, writeExecutable, writeFile } from './world.ts'

function source(world: CiWorld): string {
  return path.join(world.directory, 'source')
}

function clone(world: CiWorld): string {
  return path.join(world.directory, 'clone')
}

// 開発コンテナが起動のときに実行するスクリプトを、開発者のリポジトリで実行する。引数を渡さないので、スクリプトは自分を含むリポジトリを対象にする
function startContainer(world: CiWorld): void {
  world.run('bash', [path.join(clone(world), '.devcontainer/exclude-pages-store.sh')], world.directory)
  assert.equal(world.last.status, 0, world.last.stderr)
}

function placeScript(repository: string): void {
  mkdirSync(path.join(repository, '.devcontainer'), { recursive: true })
  copyFileSync(path.join(REPOSITORY, '.devcontainer/exclude-pages-store.sh'), path.join(repository, '.devcontainer/exclude-pages-store.sh'))
}

Given('開発者のリポジトリに、取得済みの保管用のブランチがある', function (this: CiWorld) {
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

Given('開発コンテナが、2 回起動した', function (this: CiWorld) {
  startContainer(this)
  startContainer(this)
})

Given('開発者のリポジトリに、リモートのリポジトリの設定が無い', function (this: CiWorld) {
  mkdirSync(clone(this))
  git(clone(this), ['init', '-q', '-b', 'main'])
  placeScript(clone(this))
})

const EXCLUDE = '^refs/heads/pages-store'
const TRACKING = 'refs/remotes/origin/pages-store'

Given('開発者のリポジトリに、保管用のブランチを取得の対象から除外する設定が無い', function (this: CiWorld) {
  const repository = clone(this)
  placeScript(repository)
  respondGit(this, {
    [`-C ${repository} remote get-url origin`]: [{ stdout: 'https://github.com/acme-labs/example-repo.git\n' }],
    [`-C ${repository} config --get --fixed-value remote.origin.fetch ${EXCLUDE}`]: [{ status: 1 }],
    [`-C ${repository} config --add remote.origin.fetch ${EXCLUDE}`]: [{}],
  })
})

Given('開発者のリポジトリに、保管用のブランチが取得されている', function (this: CiWorld) {
  respondGit(this, {
    [`-C ${clone(this)} show-ref --verify --quiet ${TRACKING}`]: [{}],
    [`-C ${clone(this)} update-ref -d ${TRACKING}`]: [{}],
  })
})

When('開発者が、リモートのリポジトリの更新を取得する', function (this: CiWorld) {
  const origin = source(this)
  commitFile(origin, 'main2.txt', 'main2', 'main2')
  git(origin, ['switch', '-q', 'pages-store'])
  commitFile(origin, 'store2.txt', 'store2', 'store2')
  git(origin, ['switch', '-q', 'main'])
  this.run('git', ['fetch', '--prune'], clone(this))
  assert.equal(this.last.status, 0, this.last.stderr)
})

When('開発者が、開発コンテナを起動する', function (this: CiWorld) {
  startContainer(this)
})

Then('開発者のリポジトリに、保管用のブランチが無い', function (this: CiWorld) {
  assert.deepEqual(
    git(clone(this), ['for-each-ref', '--format=%(refname)', 'refs/remotes']).split('\n'),
    ['refs/remotes/origin/HEAD', 'refs/remotes/origin/main'],
  )
})

Then('main の新しい commit が取得される', function (this: CiWorld) {
  assert.equal(git(clone(this), ['rev-parse', 'origin/main']), git(source(this), ['rev-parse', 'main']))
})

Then('保管用のブランチを取得の対象から除外する設定が追加される', function (this: CiWorld) {
  assert.deepEqual(gitCalls(this).filter(line => line.includes(' config --add ')), [`-C ${clone(this)} config --add remote.origin.fetch ${EXCLUDE}`])
})

Then('取得されていた保管用のブランチが削除される', function (this: CiWorld) {
  assert.deepEqual(gitCalls(this).filter(line => line.includes(' update-ref ')), [`-C ${clone(this)} update-ref -d ${TRACKING}`])
})

Then('開発コンテナが正常に起動する', function (this: CiWorld) {
  assert.equal(this.last.status, 0, this.last.stderr)
})

Then('リモートのリポジトリの設定が追加されない', function (this: CiWorld) {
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

Given('PR が、開発コンテナの定義を変更している', function (this: CiWorld) {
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

When('GitHub が、PR のテストスイートを実行する環境の作成を開始する', function (this: CiWorld) {
  const script = readFileSync(path.join(REPOSITORY, 'libs/repo/ci/bin/dev-container.sh'), 'utf8')
  const output = path.join(this.directory, 'github-output.txt')
  writeFile(output, '')
  runScript(this, 'bash libs/repo/ci/bin/dev-container.sh up', workspace(this), {
    GITHUB_WORKSPACE: workspace(this),
    RUNNER_TEMP: this.subdirectory('runner'),
    GITHUB_OUTPUT: output,
    PECOT_CI_IMAGE_REPO: 'registry.example/image',
    CONTAINER_TOOL_LOG: path.join(this.directory, 'container-tools.log'),
    // devcontainer の CLI を導入済みにする
    DEVCONTAINER_CLI_VERSION: /^CLI_VERSION=(.+)$/m.exec(script)?.[1] ?? '',
  })
})

Then('変更後の定義から作成した開発コンテナが起動する', function (this: CiWorld) {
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
  'ブランチの開発コンテナの定義のイメージが、レジストリに公開されている',
  'main の開発コンテナの定義のイメージが、レジストリに公開されている',
  '開発コンテナの定義を変更するブランチがある',
]
for (const step of PUBLISHED) {
  Given(step, function (this: CiWorld) {
    publishedDefinition(this)
  })
}

// イメージのワークフローを起動するイベントと、そのイベントで実行される job の、イメージを build する step
const IMAGE_EVENTS = [
  { step: '開発者が、そのブランチの開発コンテナのイメージの公開を開始する', event: 'workflow_dispatch', ref: 'refs/heads/topic', job: 'publish', title: 'Build and push image' },
  { step: '開発者が、開発コンテナの定義を変更する PR を main にマージする', event: 'push', ref: 'refs/heads/main', job: 'publish', title: 'Build and push image' },
  { step: '開発者が、そのブランチの PR を作成する', event: 'pull_request', ref: 'refs/pull/1/merge', job: 'build', title: 'Build image' },
]
for (const { step, event, ref, job, title } of IMAGE_EVENTS) {
  When(step, function (this: CiWorld) {
    const build = workflowStep('devcontainer-image.yml', job, title)
    this.run('bash', ['-eo', 'pipefail', '-c', text(build['run'])], REPOSITORY, {
      GITHUB_EVENT_NAME: event,
      GITHUB_REF: ref,
      PECOT_CI_IMAGE_REPO: text(record(build['env'])['PECOT_CI_IMAGE_REPO']),
      NO_CACHE: 'false',
      GITHUB_WORKSPACE: workspace(this),
      RUNNER_TEMP: this.subdirectory('runner'),
      CONTAINER_TOOL_LOG: path.join(this.directory, 'container-tools.log'),
    })
  })
}

function builds(world: CiWorld): string[] {
  return toolCalls(world).filter(call => call.startsWith('devcontainer build'))
}

Then('イメージが build されない', function (this: CiWorld) {
  assert.deepEqual({ status: this.last.status, builds: builds(this) }, { status: 0, builds: [] }, this.last.stdout + this.last.stderr)
})

Then('定義のタグと `latest` のタグを付与したイメージが、レジストリに公開される', function (this: CiWorld) {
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

Then('イメージが、レジストリに公開されない', function (this: CiWorld) {
  const published = toolCalls(this).filter(call => call.includes('--output type=registry') || call.startsWith('docker push'))
  assert.deepEqual(published, [])
})

// --- actionlint の feature ---

Given('取得した actionlint の checksum が、定義の値と異なる', function (this: CiWorld) {
  const arch = execFileSync('dpkg', ['--print-architecture'], { encoding: 'utf8' }).trim()
  const release = this.subdirectory('actionlint-release/v1.0.0')
  const asset = `actionlint_1.0.0_linux_${arch}.tar.gz`
  writeExecutable(path.join(release, 'actionlint'), '#!/bin/sh\n')
  execFileSync('tar', ['-czf', asset, 'actionlint'], { cwd: release })
  writeFile(path.join(release, 'actionlint_1.0.0_checksums.txt'), `${'0'.repeat(64)}  ${asset}\n`)
})

When('開発者が、開発コンテナのイメージを build する', function (this: CiWorld) {
  runScript(this, 'bash .devcontainer/features/actionlint/install.sh', this.directory, {
    VERSION: '1.0.0',
    ACTIONLINT_DOWNLOAD_BASE: `file://${path.join(this.directory, 'actionlint-release')}`,
    ACTIONLINT_INSTALL_DIR: this.subdirectory('actionlint-bin'),
  })
})

Then('イメージの build が失敗する', function (this: CiWorld) {
  assert.match(this.last.stderr + this.last.stdout, /actionlint_1\.0\.0_linux_\w+\.tar\.gz: FAILED/)
  assert.notEqual(this.last.status, 0)
})

Then('actionlint が、イメージに配置されない', function (this: CiWorld) {
  assert.equal(existsSync(path.join(this.directory, 'actionlint-bin/actionlint')), false)
})

// --- 開発コンテナの作成 ---

Given('開発者のリポジトリに、hook の配置先の設定が無い', function (this: CiWorld) {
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

When('開発者が、開発コンテナを作成する', function (this: CiWorld) {
  this.run('bash', [path.join(clone(this), '.devcontainer/post-create.sh')], this.directory, { CI: '', RECORD_CALL_LOG: path.join(this.directory, 'calls.log') })
})

// 導入された hook の種類。hook は、pre-commit の 1 回の呼び出しで導入される
function installedHooks(world: CiWorld): readonly string[] {
  assert.equal(world.last.status, 0, world.last.stdout + world.last.stderr)
  const calls = readFileSync(path.join(world.directory, 'calls.log'), 'utf8').split('\n')
  const installs = calls.filter(call => call.startsWith('pre-commit ')).map(call => call.replace(/ \[plugins=.*$/, ''))
  const [prefix, suffix] = ['pre-commit install --allow-missing-config', ` [cwd=${clone(world)}]`]
  assert.deepEqual(installs.map(call => call.startsWith(prefix) && call.endsWith(suffix)), [true], installs.join('\n'))
  const [install = ''] = installs
  return install.slice(prefix.length, -suffix.length).split(' -t ').slice(1)
}

Then('commit のときに実行される 2 種類の hook が導入される', function (this: CiWorld) {
  assert.deepEqual(installedHooks(this).filter(hook => hook !== 'pre-push'), ['pre-commit', 'commit-msg'])
})

Then('push のときに実行される hook が導入される', function (this: CiWorld) {
  assert.ok(installedHooks(this).includes('pre-push'))
})
