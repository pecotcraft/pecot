/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { addFile, branchHead, cleanUpLater, cloneSandbox, deleteBranchLater, limitedToken, removeFile, requireTemporaryRepository, sandboxSlug, waitForCompletedRun } from './sandbox-github.ts'
import type { CiWorld, GitResponse } from './world.ts'
import { commandPath, commitFile, DOUBLES, git, doesGitSucceed, gitCalls, installGh, literal, PEELED, record, REPOSITORY, respondGit, runScript, text, workflowStep, writeExecutable, writeFile } from './world.ts'

const BRANCH = 'release/run-1-1'
const SHA_STEPS = ['Check sha input', 'Verify sha', 'Check system integration tests']
const REPOSITORY_SLUG = 'acme-labs/example-repo'
const INTEGRATION = '.github/workflows/system-integration.yml'
const INTEGRATION_RUNS = `repos/${REPOSITORY_SLUG}/actions/workflows/system-integration.yml/runs?branch=main&event=push&per_page=100`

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
  for (const script of ['release-land.sh', 'check-main-system-integration.sh']) copyFileSync(path.join(REPOSITORY, 'libs/ci/bin', script), path.join(work, 'libs/ci/bin', script))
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

// push が拒否されるたびに取得し直す main の先頭と、その先頭とのマージのコミット
const ADVANCED_MAINS = ['c1', 'c2'].map(prefix => prefix.padEnd(40, '0'))
const MERGES = ['d1', 'd2'].map(prefix => prefix.padEnd(40, '0'))
const FORBIDDEN = 'fatal: unable to access \'https://github.com/acme-labs/example-repo.git/\': The requested URL returned error: 403\n'

function pushLine(target: string): string {
  return `push --porcelain --atomic origin ${target}:refs/heads/main :refs/heads/${BRANCH}`
}

function mergeLine(world: CiWorld): string {
  return `merge --quiet --no-ff --no-verify -m chore(release): merge main into publish ${world.value('RELEASE')}`
}

// git push --porcelain --atomic が、main の更新を拒否されたときの出力
function rejectedPush(target: string, reason = '[rejected] (fetch first)'): GitResponse {
  return {
    status: 1,
    stdout: `To https://github.com/acme-labs/example-repo.git\n!\t${target}:refs/heads/main\t${reason}\n!\t:refs/heads/${BRANCH}\t[rejected] (atomic push failed)\nDone\n`,
    stderr: 'error: failed to push some refs to \'https://github.com/acme-labs/example-repo.git\'\n',
  }
}

// git のテストダブルに、リリースのコミットがある一時ブランチの応答を用意する。mains は、fetch のたびに取得する main の先頭
function respondRelease(world: CiWorld, mains: readonly string[]): void {
  mkdirSync(scene(world).work)
  const base = 'a'.repeat(40)
  const released = 'b'.repeat(40)
  world.values.set('BASE', base)
  world.values.set('RELEASE', released)
  const targets = [released, ...MERGES]
  respondGit(world, {
    [`rev-parse refs/heads/${BRANCH}`]: [{ stdout: `${released}\n` }],
    [`rev-parse ${base}${PEELED}`]: [{ stdout: `${base}\n` }],
    [`log -1 --format=%s ${released}`]: [{ stdout: 'chore(release): publish\n' }],
    'fetch --quiet origin +refs/heads/main:refs/remotes/origin/main': [{}],
    'rev-parse refs/remotes/origin/main': [base, ...mains].map(main => ({ stdout: `${main}\n` })),
    [`merge-base --is-ancestor ${base} ${released}`]: [{}],
    [`checkout --quiet --detach ${released}`]: [{}],
    'rev-parse HEAD': targets.map(target => ({ stdout: `${target}\n` })),
    ...Object.fromEntries(mains.flatMap(main => [
      [`merge-base --is-ancestor ${main} ${released}`, [{ status: 1 }]],
      [`checkout --quiet --detach ${main}`, [{}]],
    ])),
    [mergeLine(world)]: [{}],
  })
}

function pushCalls(world: CiWorld): readonly string[] {
  return gitCalls(world).filter(line => line.startsWith('push '))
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

interface IntegrationRun {
  readonly number: number
  readonly commit: string
  readonly status: string
  readonly conclusion?: string
}

function runUrl(number: number): string {
  return `https://github.com/${REPOSITORY_SLUG}/actions/runs/${String(number)}`
}

// main のシステム統合テストの実行の一覧を、gh のテストダブルに用意する
function respondIntegration(world: CiWorld, runs: readonly IntegrationRun[]): void {
  installGh(world, {
    [INTEGRATION_RUNS]: {
      workflow_runs: runs.map(({ number, commit, status, conclusion }) => ({ id: number, run_number: number, path: INTEGRATION, event: 'push', head_branch: 'main', head_sha: commit, status, conclusion, html_url: runUrl(number) })),
    },
  })
}

// release.yml の sha の確認の step と Run release の runCmd を、ワークフローと同じ順に実行する
function runWorkflow(world: CiWorld, input: string): void {
  const { work } = createScene(world)
  const inputs = record(JSON.parse(world.fill(input)))
  const environment = { DRY_RUN: String(inputs['dry-run']), INPUT_SHA: text(inputs['sha']), GITHUB_REPOSITORY: REPOSITORY_SLUG }
  // リリースを止める Given が無ければ、main の先頭の commit で成功している
  if (world.environment['GH_DOUBLE'] === undefined) respondIntegration(world, [{ number: 1, commit: originReference(world, 'refs/heads/main'), status: 'completed', conclusion: 'success' }])
  for (const name of SHA_STEPS) {
    const step = workflowStep('release.yml', 'release', name)
    if (step['if'] === '${{ !inputs.dry-run }}' && environment.DRY_RUN === 'true') continue
    const source = text(step['run'])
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

// origin の update hook で main を進める。hook は、push の検査の後、ref のロックの前に実行される
Given('origin が `release.yml` の push を受け付けている間に、origin の main に commit が 1 件追加される', function (this: CiWorld) {
  release(this)
  const { origin, other } = scene(this)
  git(other, ['checkout', '-q', '--detach', 'origin/main'])
  const added = commitFile(other, 'other.txt', 'o\n', 'feat: advance other.txt')
  git(other, ['push', '-q', 'origin', 'HEAD:refs/pending/main'])
  this.values.set('ADDED', added)
  writeExecutable(path.join(origin, 'hooks/update'), [
    '#!/bin/sh',
    'if [ "$1" = refs/heads/main ] && [ ! -e advanced ]; then',
    '  touch advanced',
    `  git update-ref refs/heads/main ${added}`,
    'fi',
    '',
  ].join('\n'))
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

Given('origin の main の先頭が、リリースの起点の commit のままになっている', function (this: CiWorld) {
  respondRelease(this, [])
  respondGit(this, { [pushLine(this.value('RELEASE'))]: [{ stdout: 'Done\n' }] })
})

Given('GitHub が、main への push を、権限の不足による 403 のエラーで拒否する', function (this: CiWorld) {
  respondRelease(this, [])
  respondGit(this, { [pushLine(this.value('RELEASE'))]: [{ status: 128, stderr: FORBIDDEN }] })
})

Given('main への 1 回目と 2 回目の push の直前に、origin の main に commit が 1 件ずつ追加され、push が「fetch first」で拒否される', function (this: CiWorld) {
  respondRelease(this, ADVANCED_MAINS)
  const [first = ''] = MERGES
  respondGit(this, Object.fromEntries([this.value('RELEASE'), first].map(target => [pushLine(target), [rejectedPush(target)]])))
})

Given('3 回目の push の直前には、origin の main に commit が追加されない', function (this: CiWorld) {
  const [, second = ''] = MERGES
  respondGit(this, { [pushLine(second)]: [{ stdout: 'Done\n' }] })
})

Given('ほかの push が origin の main を更新している途中で、`release.yml` の push が拒否される', function (this: CiWorld) {
  respondRelease(this, [])
  const target = this.value('RELEASE')
  respondGit(this, { [pushLine(target)]: [rejectedPush(target, '[remote rejected] (atomic transaction failed)')] })
})

Given('拒否の後に、origin の main に commit が 1 件追加される', function (this: CiWorld) {
  const [added = ''] = ADVANCED_MAINS
  const [merged = ''] = MERGES
  const base = this.value('BASE')
  this.values.set('ADDED', added)
  respondGit(this, {
    'rev-parse refs/remotes/origin/main': [base, base, added].map(main => ({ stdout: `${main}\n` })),
    [`merge-base --is-ancestor ${added} ${this.value('RELEASE')}`]: [{ status: 1 }],
    [`checkout --quiet --detach ${added}`]: [{}],
    [pushLine(merged)]: [{ stdout: 'Done\n' }],
  })
})

Given('GitHub のリポジトリに、リリースのコミットの一時ブランチがある', function (this: CiWorld) {
  requireTemporaryRepository()
  const { work } = scene(this)
  cloneSandbox(work)
  this.values.set('BASE', git(work, ['rev-parse', 'HEAD']))
  git(work, ['switch', '-q', '-c', BRANCH])
  this.values.set('RELEASE', commitFile(work, 'version.txt', '1.0.0\n', 'chore(release): publish'))
  deleteBranchLater(this, BRANCH)
  git(work, ['push', '-q', 'origin', BRANCH])
})

Given('`release.yml` のトークンの権限が、リポジトリの読み取りだけになっている', function (this: CiWorld) {
  this.environment['GH_TOKEN'] = limitedToken({ contents: 'read' })
})

Given('main の先頭の commit で、システム統合テストの最新の実行が失敗している', function (this: CiWorld) {
  createScene(this)
  const commit = this.value('BASE')
  respondIntegration(this, [
    { number: 7, commit, status: 'completed', conclusion: 'failure' },
    { number: 6, commit, status: 'completed', conclusion: 'success' },
  ])
})

Given('main の先頭の commit のシステム統合テストが実行中になっている', function (this: CiWorld) {
  const { work } = createScene(this)
  this.values.set('BEFORE', this.value('BASE'))
  this.values.set('BASE', commitFile(work, 'feature.txt', 'feature\n', 'feat: feature'))
  git(work, ['push', '-q', 'origin', 'main'])
})

Given('1 つ前の commit のシステム統合テストが成功している', function (this: CiWorld) {
  respondIntegration(this, [
    { number: 7, commit: this.value('BASE'), status: 'in_progress' },
    { number: 6, commit: this.value('BEFORE'), status: 'completed', conclusion: 'success' },
  ])
})

Given('GitHub のリポジトリの main で、システム統合テストのワークフローの最新の実行が失敗している', async function (this: CiWorld) {
  requireTemporaryRepository()
  const content = 'name: system-integration\non:\n  push:\n    branches: [main]\njobs:\n  tests:\n    runs-on: ubuntu-latest\n    steps:\n      - name: Fail\n        run: exit 1\n'
  cleanUpLater(this, () => {
    removeFile('main', INTEGRATION)
  })
  const commit = addFile('main', INTEGRATION, content)
  const run = await waitForCompletedRun(commit, INTEGRATION)
  assert.equal(run['conclusion'], 'failure')
  this.values.set('SHA', commit)
  this.values.set('RUN_URL', text(run['html_url']))
})

When('`release.yml` が、システム統合テストの結果を確認する', function (this: CiWorld, command: string) {
  runScript(this, `bash ${command.trim()}`, REPOSITORY, { GITHUB_REPOSITORY: sandboxSlug() })
})

When('開発者が、`sha` に main の先頭の commit の完全な SHA を指定して、`release.yml` を本番で実行する', function (this: CiWorld, input: string) {
  runWorkflow(this, input)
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

Then('origin の main の先頭がマージのコミットになる', function (this: CiWorld) {
  const { origin } = scene(this)
  const [merged = ''] = MERGES
  const isDouble = !existsSync(origin)
  const main = isDouble ? pushCalls(this).at(-1) : git(origin, ['rev-parse', 'main^2'])
  assert.deepEqual({ status: this.last.status, main }, { status: 0, main: isDouble ? pushLine(merged) : this.value('RELEASE') })
})

Then('マージのコミットの親に、追加された commit が含まれる', function (this: CiWorld) {
  const { origin } = scene(this)
  if (existsSync(origin)) {
    assert.equal(git(origin, ['rev-parse', 'main^1']), this.value('ADDED'))
    return
  }
  const calls = gitCalls(this)
  const merge = calls.indexOf(mergeLine(this))
  assert.equal(calls.at(merge - 1), `checkout --quiet --detach ${this.value('ADDED')}`)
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

Then(literal('終了コード 1 で終了し、origin の main が変わらない'), function (this: CiWorld) {
  assert.deepEqual({ status: this.last.status, main: originReference(this, 'refs/heads/main') }, { status: 1, main: this.value('BASE') })
})

Then('リリースのコミットが、マージのコミットを作成せずに main へ push される', function (this: CiWorld) {
  assert.deepEqual(
    { status: this.last.status, pushes: pushCalls(this), merges: gitCalls(this).filter(line => line.startsWith('merge ')) },
    { status: 0, pushes: [pushLine(this.value('RELEASE'))], merges: [] },
  )
})

Then('同じ push で、一時ブランチが削除される', function (this: CiWorld) {
  assert.deepEqual(pushCalls(this).map(line => line.split(' ').includes(`:refs/heads/${BRANCH}`)), [true])
})

Then('反映した commit の SHA と `fast-forward` が表示される', function (this: CiWorld) {
  assert.equal(this.last.stdout, `landed: ${this.value('RELEASE')} (fast-forward)\n`)
})

Then('push が 1 回だけ実行され、終了コード 1 で終了する', function (this: CiWorld) {
  assert.deepEqual({ status: this.last.status, pushes: pushCalls(this) }, { status: 1, pushes: [pushLine(this.value('RELEASE'))] })
})

Then('GitHub のエラーが表示される', function (this: CiWorld) {
  assert.ok(this.last.stderr.includes(FORBIDDEN), this.last.stderr)
})

Then('GitHub の 403 のエラーが表示される', function (this: CiWorld) {
  assert.match(this.last.stderr, /^\s*fatal: unable to access '.+': The requested URL returned error: 403$/mv)
})

Then('GitHub の main が変わらず、一時ブランチが残る', function (this: CiWorld) {
  assert.deepEqual({ main: branchHead('main'), branch: branchHead(BRANCH) }, { main: this.value('BASE'), branch: this.value('RELEASE') })
})

Then('一時ブランチを削除する push が、再実行されない', function (this: CiWorld) {
  assert.deepEqual(gitCalls(this).filter(line => line === `push origin :refs/heads/${BRANCH}`), [])
})

Then('push が拒否されるたびに、取得し直した main の先頭とリリースのコミットのマージのコミットが作成される', function (this: CiWorld) {
  const calls = gitCalls(this)
  const steps = calls.filter(line => ['fetch', 'checkout', 'merge', 'push'].includes(line.split(' ', 1)[0] ?? ''))
  const fetched = 'fetch --quiet origin +refs/heads/main:refs/remotes/origin/main'
  const attempts = ADVANCED_MAINS.flatMap((main, index) => [fetched, `checkout --quiet --detach ${main}`, mergeLine(this), pushLine(MERGES.at(index) ?? '')])
  assert.deepEqual(steps, [fetched, `checkout --quiet --detach ${this.value('RELEASE')}`, pushLine(this.value('RELEASE')), ...attempts])
})

Then('3 回目の push で、マージのコミットが main に反映される', function (this: CiWorld) {
  const [, main = ''] = ADVANCED_MAINS
  const [, merged = ''] = MERGES
  assert.deepEqual(
    { status: this.last.status, pushes: pushCalls(this).length, output: this.last.stdout },
    { status: 0, pushes: 3, output: `landed: ${merged} (merged ${main})\n` },
  )
})

Then('`release.yml` の実行が失敗する', function (this: CiWorld) {
  assert.deepEqual({ status: this.last.status, step: this.values.get('FAILED_STEP') }, { status: 1, step: 'Check system integration tests' }, this.last.stdout + this.last.stderr)
})

Then('タグと Release が作成されない', function (this: CiWorld) {
  const calls = path.join(this.directory, 'gh/calls.log')
  assert.deepEqual(
    { tags: git(scene(this).origin, ['tag', '--list']), nx: doubleLog(this), requests: existsSync(calls) ? readFileSync(calls, 'utf8') : '' },
    { tags: '', nx: '', requests: '' },
  )
})

Then('失敗したシステム統合テストの実行の URL が表示される', function (this: CiWorld) {
  assert.ok(this.last.stdout.includes(runUrl(7)), this.last.stdout)
})

Then('対象の commit のシステム統合テストが終了していないことが表示される', function (this: CiWorld) {
  assert.match(this.last.stdout, new RegExp(`${this.value('BASE')} のシステム統合テストが終了していません`))
})

Then('失敗した実行の URL が表示される', function (this: CiWorld) {
  assert.ok(this.last.stdout.includes(this.value('RUN_URL')), this.last.stdout + this.last.stderr)
})

Then('終了コード 1 で終了する', function (this: CiWorld) {
  assert.equal(this.last.status, 1, this.last.stdout + this.last.stderr)
})
