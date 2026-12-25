/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { commandPath, commitFile, DOUBLES, git, doesGitSucceed, literal, record, REPOSITORY, text, workflowStep, writeExecutable, writeFile } from './world.ts'

const BRANCH = 'release/run-1-1'
const SHA_STEPS = ['Check sha input', 'Verify sha']

interface Scene {
  readonly origin: string
  readonly work: string
  readonly other: string
}

function scene(world: CiWorld): Scene {
  return { origin: path.join(world.directory, 'origin.git'), work: path.join(world.directory, 'work'), other: path.join(world.directory, 'other') }
}

// origin と、release.yml が checkout した作業ディレクトリと、ほかの開発者の clone を作成する
function createScene(world: CiWorld): Scene {
  const { origin, work, other } = scene(world)
  if (existsSync(origin)) return { origin, work, other }
  git(world.directory, ['init', '-q', '--bare', '-b', 'main', origin])
  git(world.directory, ['clone', '-q', origin, work])
  git(work, ['checkout', '-q', '-b', 'main'])
  world.values.set('BASE', commitFile(work, 'CHANGELOG.md', 'base\n', 'chore: base'))
  git(work, ['push', '-q', 'origin', 'main'])
  git(world.directory, ['clone', '-q', origin, other])
  mkdirSync(path.join(work, 'libs/ci/bin'), { recursive: true })
  copyFileSync(path.join(REPOSITORY, 'libs/ci/bin/release-land.sh'), path.join(work, 'libs/ci/bin/release-land.sh'))
  mkdirSync(path.join(work, '.pecot/tmp/release'), { recursive: true })
  return { origin, work, other }
}

// nx release と同じく、一時ブランチにリリースのコミットとタグを作成して push する
function release(world: CiWorld, file = 'version.txt', hasCommit = true): void {
  const { work } = createScene(world)
  git(work, ['switch', '-q', '-c', BRANCH])
  if (hasCommit) {
    world.values.set('RELEASE', commitFile(work, file, '1.0.0\n', 'chore(release): publish'))
    git(work, ['tag', '-a', 'v1.0.0', '-m', 'v1.0.0'])
  }
  git(work, ['push', '-q', '--follow-tags', 'origin', BRANCH])
}

function advanceMain(world: CiWorld, file: string, content: string): string {
  const { other } = createScene(world)
  git(other, ['fetch', '-q', 'origin'])
  git(other, ['checkout', '-q', '--detach', 'origin/main'])
  const added = commitFile(other, file, content, `feat: advance ${file}`)
  git(other, ['push', '-q', 'origin', 'HEAD:refs/heads/main'])
  return added
}

function originReference(world: CiWorld, reference: string): string {
  const { origin } = scene(world)
  return doesGitSucceed(origin, ['rev-parse', '--verify', '-q', reference]) ? git(origin, ['rev-parse', '--verify', '-q', reference]) : ''
}

// push の直前に、ほかの開発者の clone から origin の main に commit を追加する
function advanceBeforePush(world: CiWorld, times: number): void {
  const { other } = createScene(world)
  const bin = world.subdirectory('git-before-push')
  symlinkSync(path.join(DOUBLES, 'git-before-push.sh'), path.join(bin, 'git'))
  const script = path.join(world.directory, 'advance-main.sh')
  writeFile(script, [
    'set -e',
    `cd '${other}'`,
    '"$REAL_GIT" fetch -q origin',
    '"$REAL_GIT" checkout -q --detach origin/main',
    'echo "$1" > "adv-$1.txt"',
    '"$REAL_GIT" add .',
    '"$REAL_GIT" commit -q -m "feat: advance $1"',
    '"$REAL_GIT" push -q origin HEAD:refs/heads/main',
    '',
  ].join('\n'))
  Object.assign(world.environment, {
    REAL_GIT: commandPath('git'),
    GIT_BEFORE_PUSH: script,
    GIT_BEFORE_PUSH_TIMES: String(times),
    GIT_BEFORE_PUSH_COUNTER: path.join(world.directory, 'pushes'),
  })
  world.prependPath(bin)
}

function pushes(world: CiWorld): number {
  return Number(readFileSync(path.join(world.directory, 'pushes'), 'utf8').trim())
}

function doubleLog(world: CiWorld): string {
  const log = path.join(world.directory, 'pnpm.log')
  return existsSync(log) ? readFileSync(log, 'utf8') : ''
}

function stepScript(world: CiWorld, name: string, source: string): string {
  const file = path.join(world.directory, `${name.replaceAll(' ', '-')}.sh`)
  writeFile(file, source)
  return file
}

// release.yml の sha の確認の step と Run release の runCmd を、ワークフローと同じ順に実行する
function runWorkflow(world: CiWorld, input: string): void {
  const { work } = createScene(world)
  const inputs = record(JSON.parse(world.fill(input)))
  const environment = { DRY_RUN: String(inputs['dry-run']), INPUT_SHA: text(inputs['sha']) }
  for (const name of SHA_STEPS) {
    const source = text(workflowStep('release.yml', 'release', name)['run'])
    const run = world.run('bash', ['-e', stepScript(world, name, source)], work, environment)
    if (run.status !== 0) {
      world.values.set('FAILED_STEP', name)
      return
    }
  }
  if (environment.INPUT_SHA !== '') git(work, ['checkout', '-q', '--detach', environment.INPUT_SHA])
  const stubs = world.subdirectory('stubs')
  symlinkSync(path.join(DOUBLES, 'pnpm.sh'), path.join(stubs, 'pnpm'))
  symlinkSync(path.join(DOUBLES, 'gh.mjs'), path.join(stubs, 'gh'))
  world.prependPath(stubs)
  const command = text(record(workflowStep('release.yml', 'release', 'Run release')['with'])['runCmd'])
  assert.ok(command.includes('cd /workspaces/base/pecot &&'))
  world.run('bash', [stepScript(world, 'Run release', command.replace('cd /workspaces/base/pecot', () => `cd '${work}'`))], world.directory, {
    ...environment,
    BOT_NAME: 'bot',
    BOT_EMAIL: 'bot@example.com',
    RUN_ID: '1',
    RUN_ATTEMPT: '1',
    PNPM_DOUBLE_LOG: path.join(world.directory, 'pnpm.log'),
  })
}

Given('開発者が、`sha` に、origin の main に無い commit の完全な SHA を指定している', function (this: CiWorld) {
  const { work } = createScene(this)
  git(work, ['switch', '-q', '-c', 'local-only'])
  this.values.set('SHA', commitFile(work, 'x.txt', 'x\n', 'feat: not pushed'))
})

Given('開発者が、`sha` に main の commit の SHA の先頭 7 桁を指定している', function (this: CiWorld) {
  createScene(this)
  this.values.set('SHA', this.value('BASE').slice(0, 7))
})

Given('main に、リリースする変更がある', function (this: CiWorld) {
  createScene(this)
})

Given('リリースの実行中に、main に commit が追加されない', function (this: CiWorld) {
  assert.equal(originReference(this, 'refs/heads/main'), this.value('BASE'))
})

Given('nx release が、一時ブランチとタグを push した後に、終了コード 3 で失敗する', function (this: CiWorld) {
  createScene(this)
  this.environment['NX_MODE'] = 'fail-after'
})

Given('nx release が、一時ブランチを push する前に失敗する', function (this: CiWorld) {
  createScene(this)
  this.environment['NX_MODE'] = 'fail-before'
})

Given('リリースのコミットの作成の後に、origin の main に commit が 1 件追加されている', function (this: CiWorld) {
  release(this)
  this.values.set('ADDED', advanceMain(this, 'other.txt', 'o\n'))
})

Given('`release.yml` が main を取得した後、push する前に、origin の main に commit が 1 件追加される', function (this: CiWorld) {
  release(this)
  advanceBeforePush(this, 1)
})

Given('`release.yml` が push するたびに、その直前に origin の main に commit が追加される', function (this: CiWorld) {
  release(this)
  advanceBeforePush(this, 99)
})

Given('一時ブランチの先頭が、リリースの起点の commit のままになっている', function (this: CiWorld) {
  release(this, 'version.txt', false)
  assert.equal(originReference(this, `refs/heads/${BRANCH}`), this.value('BASE'))
})

Given('origin の main に追加された commit とリリースのコミットが、同じファイルを別の内容に変更している', function (this: CiWorld) {
  release(this, 'CHANGELOG.md')
  this.values.set('MAIN', advanceMain(this, 'CHANGELOG.md', 'conflicting\n'))
})

Given('origin のリポジトリが、main への push を拒否する', function (this: CiWorld) {
  release(this)
  writeExecutable(path.join(scene(this).origin, 'hooks/pre-receive'), '#!/bin/sh\necho \'denied: fetch first\' >&2\nexit 1\n')
})

When('`release.yml` が、リリースのコミットを main に反映する', function (this: CiWorld, command: string) {
  const [script = '', ...arguments_] = this.fill(command).trim().split(' ')
  this.run('bash', [path.join(REPOSITORY, script), ...arguments_], scene(this).work)
})

When('開発者が、`release.yml` を本番で実行する', function (this: CiWorld, input: string) {
  runWorkflow(this, input)
})

When('開発者が、main の commit の完全な SHA を指定して、`release.yml` を本番で実行する', function (this: CiWorld, input: string) {
  runWorkflow(this, input)
})

When('開発者が、`sha` を指定せずに、`release.yml` を dry-run で実行する', function (this: CiWorld, input: string) {
  runWorkflow(this, input)
})

Then('`sha` の確認が失敗し、リリースが実行されない', function (this: CiWorld) {
  const failed = workflowStep('release.yml', 'release', this.value('FAILED_STEP'))
  const release_ = workflowStep('release.yml', 'release', 'Run release')
  assert.deepEqual(
    { status: this.last.status, before: Number(failed['index']) < Number(release_['index']), nx: doubleLog(this), main: originReference(this, 'refs/heads/main') },
    { status: 1, before: true, nx: '', main: this.value('BASE') },
  )
})

Then('origin の main の先頭がリリースのコミットになり、リリースのタグがそのコミットを指す', function (this: CiWorld) {
  const released = originReference(this, 'refs/tags/v1.0.0^{commit}')
  assert.deepEqual(
    { status: this.last.status, main: originReference(this, 'refs/heads/main'), subject: git(scene(this).origin, ['log', '-1', '--format=%s', 'main']) },
    { status: 0, main: released, subject: 'chore(release): publish' },
  )
})

Then('一時ブランチが削除される', function (this: CiWorld) {
  assert.equal(originReference(this, `refs/heads/${BRANCH}`), '')
})

Then('一時ブランチが残る', function (this: CiWorld) {
  assert.notEqual(originReference(this, `refs/heads/${BRANCH}`), '')
})

Then('origin の main の先頭がマージのコミットになり、その親が、追加された commit とリリースのコミットになる', function (this: CiWorld) {
  const { origin } = scene(this)
  assert.deepEqual(
    { status: this.last.status, parents: git(origin, ['log', '-1', '--format=%P', 'main']).split(' ') },
    { status: 0, parents: [this.value('ADDED'), this.value('RELEASE')] },
  )
})

Then('origin の main の先頭がマージのコミットになり、その親に、追加された commit が含まれる', function (this: CiWorld) {
  const { origin } = scene(this)
  assert.deepEqual(
    { status: this.last.status, second: git(origin, ['rev-parse', 'main^2']), added: git(origin, ['show', 'main^1:adv-0.txt']) },
    { status: 0, second: this.value('RELEASE'), added: '0' },
  )
})

Then('リリースのコミットを作成しなかったことが表示される', function (this: CiWorld) {
  assert.deepEqual({ status: this.last.status, output: this.last.stdout.trim() }, { status: 0, output: 'skipped: no release commit' })
})

Then('origin の main が変わらず、一時ブランチが削除される', function (this: CiWorld) {
  assert.deepEqual(
    { main: originReference(this, 'refs/heads/main'), branch: originReference(this, `refs/heads/${BRANCH}`) },
    { main: this.value('BASE'), branch: '' },
  )
})

Then('nx release が dry-run で実行され、その出力がログに表示される', function (this: CiWorld) {
  assert.deepEqual(
    { status: this.last.status, nx: doubleLog(this).trim(), shown: this.last.stdout.includes('dry-run plan') },
    { status: 0, nx: 'exec nx release --dry-run --verbose --yes', shown: true },
  )
})

Then('origin の main が変わらず、一時ブランチも作成されない', function (this: CiWorld) {
  assert.deepEqual(
    { main: originReference(this, 'refs/heads/main'), branches: git(scene(this).origin, ['for-each-ref', '--format=%(refname)', 'refs/heads']) },
    { main: this.value('BASE'), branches: 'refs/heads/main' },
  )
})

Then('終了コード 1 で終了し、リリースのコミットを main に反映できない理由が表示される', function (this: CiWorld) {
  assert.deepEqual(
    { status: this.last.status, errors: this.last.stderr.split('\n').filter(line => line.startsWith('error:')) },
    { status: 1, errors: [`error: failed to merge main into the release commit (branch: ${BRANCH})`] },
  )
})

Then('origin の main が変わらず、一時ブランチが残る', function (this: CiWorld) {
  assert.deepEqual(
    { main: originReference(this, 'refs/heads/main'), branch: originReference(this, `refs/heads/${BRANCH}`) },
    { main: this.values.get('MAIN') ?? this.value('BASE'), branch: this.value('RELEASE') },
  )
})

Then('push を 5 回実行した後に、終了コード 1 で終了する', function (this: CiWorld) {
  assert.deepEqual({ status: this.last.status, pushes: pushes(this) }, { status: 1, pushes: 5 })
})

Then('push を再試行せずに、終了コード 1 で終了する', function (this: CiWorld) {
  assert.deepEqual({ status: this.last.status, retried: this.last.stderr.includes('retry:') }, { status: 1, retried: false })
})

Then('origin の main に、リリースのコミットが反映される', function (this: CiWorld) {
  assert.equal(originReference(this, 'refs/heads/main'), originReference(this, 'refs/tags/v1.0.0^{commit}'))
})

Then('終了コード 3 で終了する', function (this: CiWorld) {
  assert.equal(this.last.status, 3)
})

Then(literal('終了コード 1 で終了し、origin の main が変わらない'), function (this: CiWorld) {
  assert.deepEqual({ status: this.last.status, main: originReference(this, 'refs/heads/main') }, { status: 1, main: this.value('BASE') })
})
