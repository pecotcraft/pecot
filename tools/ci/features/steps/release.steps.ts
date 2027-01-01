/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { FAILURE_STATUS } from './outcome.steps.ts'
import { addFile, branchHead, cleanUpLater, cloneSandbox, deleteBranchLater, limitedToken, removeFile, requireTemporaryRepository, sandboxSlug, waitForCompletedRun } from './sandbox-github.ts'
import type { CiWorld, GitResponse } from './world.ts'
import { addPaths, commandPath, commitFile, DOUBLES, doesGitSucceed, failGh, git, gitCalls, installGh, list, PEELED, record, REPOSITORY, respondGit, runScript, text, workflowStep, writeExecutable, writeFile } from './world.ts'

const BRANCH = 'release/run-1-1'
// リリースの前の確認の最後の step
const LAST_CHECK = 'Check system integration tests'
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
  mkdirSync(path.join(work, 'tools/ci/bin'), { recursive: true })
  for (const script of ['release-land.sh', 'check-main-system-integration.sh']) copyFileSync(path.join(REPOSITORY, 'tools/ci/bin', script), path.join(work, 'tools/ci/bin', script))
  cpSync(path.join(REPOSITORY, 'tools/ci/src'), path.join(work, 'tools/ci/src'), { recursive: true })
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
function respondIntegration(world: CiWorld, runs: readonly IntegrationRun[]): string {
  return installGh(world, {
    [INTEGRATION_RUNS]: {
      workflow_runs: runs.map(({ number, commit, status, conclusion }) => ({ id: number, run_number: number, path: INTEGRATION, event: 'push', head_branch: 'main', head_sha: commit, status, conclusion, html_url: runUrl(number) })),
    },
  })
}

// release.yml の sha の確認の step と Run release の runCmd を、ワークフローと同じ順に実行する
function runWorkflow(world: CiWorld, isDryRun: boolean, sha: string): void {
  const { work } = createScene(world)
  const paths = path.join(world.directory, 'github-path')
  writeFile(paths, '')
  const environment = { DRY_RUN: String(isDryRun), INPUT_SHA: sha, GITHUB_REPOSITORY: REPOSITORY_SLUG, GITHUB_WORKSPACE: work, GITHUB_PATH: paths, RUNNER_TEMP: world.subdirectory('runner') }
  // リリースを止める Given が無ければ、main の先頭の commit で成功している
  if (world.environment['GH_DOUBLE'] === undefined) respondIntegration(world, [{ number: 1, commit: originReference(world, 'refs/heads/main'), status: 'completed', conclusion: 'success' }])
  const { index, names } = workflowStep('release.yml', 'release', LAST_CHECK)
  const checks = list(names).slice(0, Number(index) + 1).map(name => text(name))
  for (const name of checks) {
    const step = workflowStep('release.yml', 'release', name)
    if (step['run'] === undefined || (isDryRun && step['if'] === '${{ !inputs.dry-run }}')) continue
    const run = world.run('bash', ['-e', stepScript(world, name, text(step['run']))], work, environment)
    if (run.status !== 0) {
      world.values.set('FAILED_STEP', name)
      return
    }
    addPaths(world, paths)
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

Given('リリースの対象に指定する commit が、main に無い', function (this: CiWorld) {
  const { work } = createScene(this)
  git(work, ['switch', '-q', '-c', 'local-only'])
  this.values.set('SHA', commitFile(work, 'x.txt', 'x\n', 'feat: not pushed'))
})

Given('リリースの対象に指定する commit の SHA が、先頭の 7 桁だけになっている', function (this: CiWorld) {
  createScene(this)
  this.values.set('SHA', this.value('BASE').slice(0, 7))
})

Given('main に、リリースする変更がある', function (this: CiWorld) {
  createScene(this)
})

Given('リリースの途中で、main に commit が追加されない', function (this: CiWorld) {
  assert.equal(originReference(this, 'refs/heads/main'), this.value('BASE'))
})

Given('リリースのコミットを一時ブランチへ追加した後に、リリースの処理でエラーが発生する', function (this: CiWorld) {
  createScene(this)
  this.environment['NX_MODE'] = 'fail-after'
  // nx のテストダブルは、終了コード 3 で終了する
  this.values.set(FAILURE_STATUS, '3')
})

Given('リリースのコミットを一時ブランチへ追加する前に、リリースの処理でエラーが発生する', function (this: CiWorld) {
  createScene(this)
  this.environment['NX_MODE'] = 'fail-before'
})

Given('リリースのコミットの作成の後に、main に commit が追加された', function (this: CiWorld) {
  release(this)
  this.values.set('ADDED', advanceMain(this, 'other.txt', 'o\n'))
})

Given('リリースのコミットを反映する直前に、main に commit が追加される', function (this: CiWorld) {
  release(this)
  advanceBeforePush(this, 1)
})

// origin の update hook で main を進める。hook は、push の検査の後、ref のロックの前に実行される
Given('リモートのリポジトリが反映を受け付けている間に、main に commit が追加される', function (this: CiWorld) {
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

Given('リリースのコミットを反映する直前に、毎回 main に commit が追加される', function (this: CiWorld) {
  release(this)
  advanceBeforePush(this, 99)
})

Given('リリース用の一時ブランチに、リリースのコミットが無い', function (this: CiWorld) {
  release(this, 'version.txt', false)
  assert.equal(originReference(this, `refs/heads/${BRANCH}`), this.value('BASE'))
})

Given('main に追加された変更とリリースのコミットが、同じファイルを別の内容に変更している', function (this: CiWorld) {
  release(this, 'CHANGELOG.md')
  this.values.set('MAIN', advanceMain(this, 'CHANGELOG.md', 'conflicting\n'))
})

Given('リモートのリポジトリが、main への反映を拒否する', function (this: CiWorld) {
  release(this)
  writeExecutable(path.join(scene(this).origin, 'hooks/pre-receive'), '#!/bin/sh\necho \'denied: fetch first\' >&2\nexit 1\n')
})

Given('リリースのコミットの作成の後に、main に commit が追加されていない', function (this: CiWorld) {
  respondRelease(this, [])
  respondGit(this, { [pushLine(this.value('RELEASE'))]: [{ stdout: 'Done\n' }] })
})

Given('GitHub が、権限の不足を理由に、main への反映を拒否する', function (this: CiWorld) {
  respondRelease(this, [])
  respondGit(this, { [pushLine(this.value('RELEASE'))]: [{ status: 128, stderr: FORBIDDEN }] })
})

Given('リリースのコミットの 1 回目と 2 回目の反映の直前に、main に commit が追加される', function (this: CiWorld) {
  respondRelease(this, ADVANCED_MAINS)
  const [first = ''] = MERGES
  respondGit(this, Object.fromEntries([this.value('RELEASE'), first].map(target => [pushLine(target), [rejectedPush(target)]])))
})

Given('リリースのコミットの 3 回目の反映の直前に、main に commit が追加されない', function (this: CiWorld) {
  const [, second = ''] = MERGES
  respondGit(this, { [pushLine(second)]: [{ stdout: 'Done\n' }] })
})

Given('main のほかの更新の途中で、リリースのコミットの反映が拒否される', function (this: CiWorld) {
  respondRelease(this, [])
  const target = this.value('RELEASE')
  respondGit(this, { [pushLine(target)]: [rejectedPush(target, '[remote rejected] (atomic transaction failed)')] })
})

Given('反映の拒否の後に、main に commit が追加される', function (this: CiWorld) {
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

Given('GitHub に、リリースのコミットの一時ブランチがある', function (this: CiWorld) {
  requireTemporaryRepository()
  const { work } = scene(this)
  cloneSandbox(work)
  this.values.set('BASE', git(work, ['rev-parse', 'HEAD']))
  git(work, ['switch', '-q', '-c', BRANCH])
  this.values.set('RELEASE', commitFile(work, 'version.txt', '1.0.0\n', 'chore(release): publish'))
  deleteBranchLater(this, BRANCH)
  git(work, ['push', '-q', 'origin', BRANCH])
})

Given('リリースの処理の権限が、リポジトリの読み取りだけになっている', function (this: CiWorld) {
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

Given('main の先頭の commit のシステム統合テストが、実行中になっている', function (this: CiWorld) {
  const { work } = createScene(this)
  this.values.set('BEFORE', this.value('BASE'))
  this.values.set('BASE', commitFile(work, 'feature.txt', 'feature\n', 'feat: feature'))
  git(work, ['push', '-q', 'origin', 'main'])
})

Given('1 つ前の commit のシステム統合テストが、成功している', function (this: CiWorld) {
  respondIntegration(this, [
    { number: 7, commit: this.value('BASE'), status: 'in_progress' },
    { number: 6, commit: this.value('BEFORE'), status: 'completed', conclusion: 'success' },
  ])
})

Given('main のシステム統合テストの最新の結果が成功になっている', function (this: CiWorld) {
  createScene(this)
  respondIntegration(this, [{ number: 7, commit: this.value('BASE'), status: 'completed', conclusion: 'success' }])
})

Given('GitHub が、システム統合テストの結果の 1 回目の取得にだけ、502 のエラーを返す', function (this: CiWorld) {
  failGh(this.environment['GH_DOUBLE'] ?? '', { [`GET ${INTEGRATION_RUNS}`]: { status: 502, message: 'Server Error', times: 1 } })
})

Given('GitHub の main で、システム統合テストの最新の実行が失敗している', async function (this: CiWorld) {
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

// リリースの前の確認のうち、システム統合テストの確認で失敗したことを確認する
function expectIntegrationFailure(world: CiWorld): void {
  assert.equal(world.values.get('FAILED_STEP'), LAST_CHECK, world.last.stdout + world.last.stderr)
}

When('GitHub が、システム統合テストの結果の確認を開始する', function (this: CiWorld) {
  runScript(this, 'bash tools/ci/bin/check-main-system-integration.sh $SHA', REPOSITORY, { GITHUB_REPOSITORY: sandboxSlug() })
})

for (const step of ['開発者が、main の commit のリリースを開始する', '開発者が、リリースの本番を開始する']) {
  When(step, function (this: CiWorld) {
    runWorkflow(this, false, this.value('BASE'))
  })
}

When('開発者が、指定した commit のリリースを開始する', function (this: CiWorld) {
  runWorkflow(this, false, this.value('SHA'))
})

When('開発者が、リリースせずに、リリースの計画を確認する', function (this: CiWorld) {
  runWorkflow(this, true, '')
})

When('GitHub が、リリースのコミットの main への反映を開始する', function (this: CiWorld) {
  runScript(this, `bash tools/ci/bin/release-land.sh $BASE ${BRANCH}`, scene(this).work)
})

Then('リリースが開始されない', function (this: CiWorld) {
  const failed = workflowStep('release.yml', 'release', this.value('FAILED_STEP'))
  const release_ = workflowStep('release.yml', 'release', 'Run release')
  const calls = path.join(this.directory, 'gh/calls.log')
  assert.deepEqual(
    {
      before: Number(failed['index']) < Number(release_['index']),
      nx: doubleLog(this),
      tags: git(scene(this).origin, ['tag', '--list']),
      requests: existsSync(calls) ? readFileSync(calls, 'utf8') : '',
      main: originReference(this, 'refs/heads/main'),
    },
    { before: true, nx: '', tags: '', requests: '', main: this.value('BASE') },
  )
})

Then('リリースの前の確認が成功し、リリースの処理が開始される', function (this: CiWorld) {
  assert.equal(this.values.get('FAILED_STEP'), undefined, this.last.stdout + this.last.stderr)
  assert.match(doubleLog(this), /^exec nx release /mv)
})

Then('main の先頭が、リリースのコミットになる', function (this: CiWorld) {
  const subject = git(scene(this).origin, ['log', '-1', '--format=%s', 'main'])
  assert.deepEqual({ status: this.last.status, subject }, { status: 0, subject: 'chore(release): publish' }, this.last.stderr)
})

for (const step of ['リリースのタグが、リリースのコミットを指す', 'リリースのコミットが、main に反映される']) {
  Then(step, function (this: CiWorld) {
    const released = originReference(this, 'refs/tags/v1.0.0^{commit}')
    assert.notEqual(released, '')
    assert.equal(originReference(this, 'refs/heads/main'), released)
  })
}

Then('リリース用の一時ブランチが削除される', function (this: CiWorld) {
  assert.equal(originReference(this, `refs/heads/${BRANCH}`), '')
})

Then('リリース用の一時ブランチが作成されない', function (this: CiWorld) {
  assert.equal(git(scene(this).origin, ['for-each-ref', '--format=%(refname)', 'refs/heads']), 'refs/heads/main')
})

Then('main の内容が変わらない', function (this: CiWorld) {
  assert.equal(originReference(this, 'refs/heads/main'), this.values.get('MAIN') ?? this.value('BASE'))
})

Then('リリースのコミットが、リモートのリポジトリの一時ブランチに残る', function (this: CiWorld) {
  assert.equal(originReference(this, `refs/heads/${BRANCH}`), this.value('RELEASE'))
})

Then('リリースのコミットが、main にマージされる', function (this: CiWorld) {
  const { origin } = scene(this)
  const [merged = ''] = MERGES
  const isDouble = !existsSync(origin)
  const main = isDouble ? pushCalls(this).at(-1) : git(origin, ['rev-parse', 'main^2'])
  assert.deepEqual({ status: this.last.status, main }, { status: 0, main: isDouble ? pushLine(merged) : this.value('RELEASE') })
})

Then('追加された commit が、main に残る', function (this: CiWorld) {
  const { origin } = scene(this)
  const added = this.values.get('ADDED')
  if (added === undefined) {
    // git-before-push.sh が、push の直前に追加した commit
    assert.equal(git(origin, ['show', 'main^1:adv-0.txt']), '0')
    return
  }
  if (existsSync(origin)) {
    assert.equal(git(origin, ['log', '-1', '--format=%P', 'main']).split(' ', 1)[0], added)
    return
  }
  const calls = gitCalls(this)
  const merge = calls.indexOf(mergeLine(this))
  assert.equal(calls.at(merge - 1), `checkout --quiet --detach ${added}`)
})

Then('リリースのコミットが無いことを示すメッセージが表示される', function (this: CiWorld) {
  assert.equal(this.last.stdout.trim(), 'skipped: no release commit')
})

Then('リリースの計画が表示される', function (this: CiWorld) {
  assert.deepEqual(
    { status: this.last.status, nx: doubleLog(this).trim(), shown: this.last.stdout.includes('dry-run plan') },
    { status: 0, nx: 'exec nx release --dry-run --verbose --yes', shown: true },
  )
})

Then('リリースのコミットを main に反映できない理由が表示される', function (this: CiWorld) {
  const errors = this.last.stderr.split('\n').filter(line => line.startsWith('error:'))
  assert.deepEqual(errors, [`error: failed to merge main into the release commit (branch: ${BRANCH})`])
})

Then('main への反映が 5 回試行される', function (this: CiWorld) {
  assert.equal(pushes(this), 5)
})

Then('main への反映が再試行されない', function (this: CiWorld) {
  assert.ok(!this.last.stderr.includes('retry:'), this.last.stderr)
})

Then('リリースのコミットが、マージのコミットを作成せずに、main に反映される', function (this: CiWorld) {
  assert.deepEqual(
    { status: this.last.status, pushes: pushCalls(this), merges: gitCalls(this).filter(line => line.startsWith('merge ')) },
    { status: 0, pushes: [pushLine(this.value('RELEASE'))], merges: [] },
  )
})

Then('反映と同時に、リリース用の一時ブランチが削除される', function (this: CiWorld) {
  assert.deepEqual(pushCalls(this).map(line => line.split(' ').includes(`:refs/heads/${BRANCH}`)), [true])
})

Then('main に反映した commit が表示される', function (this: CiWorld) {
  assert.equal(this.last.stdout, `landed: ${this.value('RELEASE')} (fast-forward)\n`)
})

Then('main への反映が 1 回だけ試行される', function (this: CiWorld) {
  assert.deepEqual(pushCalls(this), [pushLine(this.value('RELEASE'))])
})

Then('権限の不足のエラーが表示される', function (this: CiWorld) {
  assert.ok(this.last.stderr.includes(FORBIDDEN), this.last.stderr)
})

Then('GitHub の権限の不足のエラーが表示される', function (this: CiWorld) {
  assert.match(this.last.stderr, /^\s*fatal: unable to access '.+': The requested URL returned error: 403$/mv)
})

Then('GitHub の main の内容が変わらない', function (this: CiWorld) {
  assert.equal(branchHead('main'), this.value('BASE'))
})

Then('リリースのコミットが、GitHub の一時ブランチに残る', function (this: CiWorld) {
  assert.equal(branchHead(BRANCH), this.value('RELEASE'))
})

Then('リリース用の一時ブランチの削除が試行されない', function (this: CiWorld) {
  assert.deepEqual(gitCalls(this).filter(line => line === `push origin :refs/heads/${BRANCH}`), [])
})

Then('反映が拒否されるたびに、リリースのコミットが main の最新の commit とマージされる', function (this: CiWorld) {
  const calls = gitCalls(this)
  const steps = calls.filter(line => ['fetch', 'checkout', 'merge', 'push'].includes(line.split(' ', 1)[0] ?? ''))
  const fetched = 'fetch --quiet origin +refs/heads/main:refs/remotes/origin/main'
  const attempts = ADVANCED_MAINS.flatMap((main, index) => [fetched, `checkout --quiet --detach ${main}`, mergeLine(this), pushLine(MERGES.at(index) ?? '')])
  assert.deepEqual(steps, [fetched, `checkout --quiet --detach ${this.value('RELEASE')}`, pushLine(this.value('RELEASE')), ...attempts])
})

Then('3 回目の試行で、リリースのコミットが main に反映される', function (this: CiWorld) {
  const [, main = ''] = ADVANCED_MAINS
  const [, merged = ''] = MERGES
  assert.deepEqual(
    { status: this.last.status, pushes: pushCalls(this).length, output: this.last.stdout },
    { status: 0, pushes: 3, output: `landed: ${merged} (merged ${main})\n` },
  )
})

Then('失敗したシステム統合テストの実行の URL が表示される', function (this: CiWorld) {
  expectIntegrationFailure(this)
  assert.ok(this.last.stdout.includes(runUrl(7)), this.last.stdout)
})

Then('対象の commit のシステム統合テストが終了していないことが表示される', function (this: CiWorld) {
  expectIntegrationFailure(this)
  assert.ok(this.last.stdout.includes(`${this.value('BASE')} のシステム統合テストが終了していません`), this.last.stdout + this.last.stderr)
})

Then('失敗した GitHub の実行の URL が表示される', function (this: CiWorld) {
  assert.ok(this.last.stdout.includes(this.value('RUN_URL')), this.last.stdout + this.last.stderr)
})
