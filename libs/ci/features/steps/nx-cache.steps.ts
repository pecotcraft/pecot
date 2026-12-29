/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリとリポの中 */
/* eslint-disable security/detect-object-injection -- キーはこのファイルの定数 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, readdirSync, readFileSync, statSync, symlinkSync, utimesSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { git, PEELED, REPOSITORY, respondGit, writeExecutable, writeFile } from './world.ts'

// nx が前回の結果を使用したときの status。outputs の無い task は local-cache-kept-existing になる
const REUSED = new Set(['local-cache', 'local-cache-kept-existing'])
// 呼び出し元の設定で、キャッシュの有無と置き場所が変わらないようにする
// CI の job の変数は、このリポのテストスイート・lint・キャッシュのサーバを指定するので、除く
const NX_VARIABLES = [
  'NX_SKIP_NX_CACHE', 'NX_CACHE_DIRECTORY', 'NX_WORKSPACE_DATA_DIRECTORY', 'NX_PROFILE', 'NX_BASE', 'NX_HEAD',
  'PECOT_NX_LANE', 'PECOT_NX_LINT_GROUP', 'PECOT_NX_CI', 'PECOT_NX_PARALLEL',
  'PECOT_CI_NX_CACHE', 'NX_SELF_HOSTED_REMOTE_CACHE_SERVER', 'NX_SELF_HOSTED_REMOTE_CACHE_ACCESS_TOKEN',
]
// テストスイートの名前と、test-<名前> の target の inputs。undefined は targetDefaults の inputs を使用する
const LANES: Readonly<Record<string, readonly string[] | undefined>> = {
  'lane-defaults': undefined,
  'lane-pecotv': ['{projectRoot}/lane-pecotv/**/*', 'sharedGlobals', 'pecotvPluginTestGlobals'],
  'lane-pecot': ['{projectRoot}/lane-pecot/**/*', 'sharedGlobals', 'pecotPluginTestGlobals'],
  'lane-tools': ['{projectRoot}/lane-tools/**/*', 'sharedGlobals', 'pecotToolsPluginTestGlobals'],
  'lane-flaky': ['{projectRoot}/lane-flaky/**/*', 'sharedGlobals', 'runtime', 'env'],
}

interface Workspace {
  readonly repository: string
  readonly base: string
  // git のテストダブルを使用するときの HEAD の commit
  readonly doubledHead?: string
  readonly failTest: string
  readonly failLint: string
  readonly lintRuns: string
  cursor: number
  writes: number
  statuses: Record<string, string>
}

const workspaces = new WeakMap<CiWorld, Workspace>()

function workspace(world: CiWorld): Workspace {
  const found = workspaces.get(world)
  if (found === undefined) throw new Error('nx のリポジトリを作成する Given の step が実行されていない')
  return found
}

// nx は mtime の秒でファイルのハッシュを使い回すので、書き換えるたびに mtime の秒を変更する
function write(current: Workspace, file: string, content: string): void {
  writeFile(file, content)
  current.writes += 2
  const stamp = Math.floor(statSync(file).mtimeMs / 1000) + current.writes
  utimesSync(file, stamp, stamp)
}

function laneSource(repository: string, name: string): string {
  return path.join(repository, LANES[name] === undefined ? name : `fx/${name}`, 'src.txt')
}

function laneTarget(inputs: readonly string[] | undefined, command: string): Record<string, unknown> {
  const target = { executor: 'nx:run-commands', dependsOn: [{ projects: ['fx-shared'], target: 'install' }, 'build'], options: { command } }
  return inputs === undefined ? target : { ...target, inputs }
}

function lanesProject(name: string, lanes: Readonly<Record<string, unknown>>): string {
  const tests = Object.fromEntries(Object.entries(lanes).map(([lane, target]) => [`test-${lane}`, target]))
  return JSON.stringify({ name, targets: { build: { executor: 'nx:run-commands', options: { command: 'echo build' } }, ...tests } })
}

function fakeAws(world: CiWorld, version: string): void {
  const bin = world.subdirectory(`aws-${version}`)
  writeExecutable(path.join(bin, 'aws'), `#!/bin/sh\necho "aws-cli/${version} Python/3.13.0 Linux/7.0.0 exe/x86_64"\n`)
  world.prependPath(bin)
}

// aws を持つディレクトリを、aws 以外へのシンボリックリンクだけを持つディレクトリに替えた PATH を返す
function pathWithoutAws(world: CiWorld): string {
  return (process.env['PATH'] ?? '').split(path.delimiter).map((directory, index) => {
    if (directory === '' || !existsSync(path.join(directory, 'aws'))) return directory
    const copied = world.subdirectory(`without-aws-${String(index)}`)
    for (const name of readdirSync(directory)) {
      if (name !== 'aws') symlinkSync(path.join(directory, name), path.join(copied, name))
    }
    return copied
  }).join(path.delimiter)
}

interface Files {
  readonly repository: string
  readonly failTest: string
  readonly failLint: string
  readonly lintRuns: string
}

// このリポの nx.json と、テストスイートと lint を持つ project を、一時ディレクトリに作成する
function writeWorkspace(world: CiWorld): Files {
  for (const name of NX_VARIABLES) Reflect.deleteProperty(process.env, name)
  const repository = world.subdirectory('workspace')
  const failTest = path.join(world.directory, 'fail-test.flag')
  const failLint = path.join(world.directory, 'fail-lint.flag')
  const lintRuns = path.join(world.directory, 'lint-runs.log')
  copyFileSync(path.join(REPOSITORY, 'nx.json'), path.join(repository, 'nx.json'))
  copyFileSync(path.join(REPOSITORY, '.nxignore'), path.join(repository, '.nxignore'))
  writeFile(path.join(repository, 'package.json'), '{"name": "cache-fixture", "private": true}\n')
  writeFile(path.join(repository, '.gitignore'), 'node_modules/\n.nx/\n.pecot/\n')
  symlinkSync(path.join(REPOSITORY, 'node_modules'), path.join(repository, 'node_modules'))
  writeFile(path.join(repository, 'shared/project.json'), JSON.stringify({
    name: 'fx-shared',
    targets: { install: { executor: 'nx:run-commands', cache: false, options: { command: 'echo install' } } },
  }))
  writeFile(path.join(repository, 'lane-lint/project.json'), JSON.stringify({
    name: 'lane-lint',
    targets: {
      'lint': { executor: 'nx:noop', dependsOn: ['lint-src'] },
      'lint-src': { executor: 'nx:run-commands', options: { command: `echo ran >> ${lintRuns} && test ! -e ${failLint}` } },
    },
  }))
  writeFile(path.join(repository, 'lane-lint/src.txt'), 'v0\n')
  const shared: Record<string, unknown> = {}
  for (const [name, inputs] of Object.entries(LANES)) {
    const target = laneTarget(inputs, name === 'lane-flaky' ? `test ! -e ${failTest}` : `echo ran ${name}`)
    if (inputs === undefined) writeFile(path.join(repository, name, 'project.json'), lanesProject(name, { [name]: target }))
    else shared[name] = target
    writeFile(laneSource(repository, name), 'v0\n')
  }
  writeFile(path.join(repository, 'fx/project.json'), lanesProject('fx', shared))
  return { repository, failTest, failLint, lintRuns }
}

// nx のリポジトリを git にコミットし、すべてのテストスイートのソースを変更した commit を、ブランチに追加する
function createWorkspace(world: CiWorld): Workspace {
  const files = writeWorkspace(world)
  const { repository } = files
  git(repository, ['init', '-q', '-b', 'main'])
  git(repository, ['add', '-A'])
  git(repository, ['commit', '-q', '-m', 'chore: init'])
  const current: Workspace = { ...files, base: git(repository, ['rev-parse', 'HEAD']), cursor: 0, writes: 0, statuses: {} }
  git(repository, ['checkout', '-q', '-b', 'feature'])
  for (const name of Object.keys(LANES)) write(current, laneSource(repository, name), 'v1\n')
  git(repository, ['add', '-A'])
  git(repository, ['commit', '-q', '-m', 'feat: touch every lane'])
  useWorkspace(world, current)
  return current
}

// git の実物を使用せずに、すべてのテストスイートのソースを変更した commit があると応答するテストダブルを配置する
function createDoubledWorkspace(world: CiWorld): Workspace {
  const files = writeWorkspace(world)
  const { repository } = files
  const base = 'a'.repeat(40)
  const head = 'b'.repeat(40)
  const changed = Object.keys(LANES).map(name => path.relative(repository, laneSource(repository, name)))
  const lines = changed.map(file => `${file}\n`).join('')
  const listed = changed.map(file => `${file}\0`).join('')
  respondGit(world, {
    'rev-parse --show-toplevel': [{ stdout: `${repository}\n` }],
    [`rev-parse --verify --quiet ${head}${PEELED}`]: [{ stdout: `${head}\n` }],
    [`rev-parse --verify --quiet ${base}`]: [{ stdout: `${base}\n` }],
    [`merge-base ${base} ${head}`]: [{ stdout: `${base}\n` }],
    [`cat-file -e ${base}`]: [{}],
    [`cat-file -e ${head}`]: [{}],
    [`-C ${repository} diff --name-only ${base} ${head}`]: [{ stdout: lines }],
    [`diff --name-only --no-renames --relative -z ${base} ${head}`]: [{ stdout: listed }],
    'merge-base main HEAD': [{ stdout: `${base}\n` }],
    [`diff --name-only --no-renames --relative -z ${base} HEAD`]: [{ stdout: listed }],
    'remote -v': [{}],
    '--version': [{ stdout: 'git version 2.54.0\n' }],
    // 一時ディレクトリに pnpm-lock.yaml が無いときの、git の終了コード
    'hash-object pnpm-lock.yaml': [{ status: 128 }],
  })
  const current: Workspace = { ...files, base, doubledHead: head, cursor: 0, writes: 0, statuses: {} }
  useWorkspace(world, current)
  return current
}

function useWorkspace(world: CiWorld, current: Workspace): void {
  Object.assign(world.environment, {
    NX_DAEMON: 'false',
    NX_CACHE_DIRECTORY: path.join(world.directory, 'nx-state/cache'),
    NX_WORKSPACE_DATA_DIRECTORY: path.join(world.directory, 'nx-state/workspace-data'),
    PECOT_VERSION_PLAN_BASE: current.base,
  })
  fakeAws(world, '2.0.0')
  workspaces.set(world, current)
}

// 所要の記録に今回の実行で追加された行から、テストスイートごとの status を読む
function newStatuses(current: Workspace): Record<string, string> {
  const file = path.join(current.repository, '.pecot/tmp/githooks-timing.tsv')
  const rows = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(row => row !== '') : []
  const fresh = rows.slice(current.cursor)
  current.cursor = rows.length
  const statuses: Record<string, string> = Object.fromEntries(Object.keys(LANES).map(name => [name, 'missing']))
  for (const row of fresh) {
    const columns = row.split('\t', 6)
    const target = (columns[2] ?? '').split(':', 2)[1] ?? ''
    if (columns.length === 5 && columns[1] === 'task' && target.startsWith('test-')) statuses[target.slice('test-'.length)] = (columns[4] ?? '').replace('status=', '')
  }
  return statuses
}

function runScript(world: CiWorld, command: string): void {
  const current = workspace(world)
  const [script = '', ...arguments_] = command.trim().split(' ')
  const head = current.doubledHead ?? git(current.repository, ['rev-parse', 'HEAD'])
  world.run('bash', [path.join(REPOSITORY, script), ...arguments_], current.repository, { PRE_COMMIT_TO_REF: head })
  current.statuses = newStatuses(current)
}

function lintRuns(world: CiWorld): number {
  const file = workspace(world).lintRuns
  return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(line => line !== '').length : 0
}

function expected(status: (name: string) => string): Record<string, string> {
  return Object.fromEntries(Object.keys(LANES).map(name => [name, status(name)]))
}

// 前回の結果を使用した status を、1 つの値にそろえる
function normalized(statuses: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(Object.entries(statuses).map(([name, status]) => [name, REUSED.has(status) ? 'reused' : status]))
}

Given('すべてのテストスイートが、前回の CI の実行で成功している', function (this: CiWorld) {
  createWorkspace(this)
  runScript(this, 'libs/ci/bin/run-affected-tests.sh')
  assert.deepEqual({ status: this.last.status, lanes: workspace(this).statuses }, { status: 0, lanes: expected(() => 'success') }, this.last.stderr)
})

Given('すべてのテストスイートが、aws コマンドの無い環境で成功している', function (this: CiWorld) {
  createWorkspace(this)
  this.environment['PATH'] = pathWithoutAws(this)
  runScript(this, 'libs/ci/bin/run-affected-tests.sh')
  assert.deepEqual({ status: this.last.status, lanes: workspace(this).statuses }, { status: 0, lanes: expected(() => 'success') }, this.last.stderr)
})

Given('その後、環境に aws コマンドがインストールされている', function (this: CiWorld) {
  Reflect.deleteProperty(this.environment, 'PATH')
  // nx.json の入力は、出力の 1 語目を aws コマンドのバージョンとして読む
  assert.match(execFileSync('aws', ['--version'], { encoding: 'utf8' }), /^aws-cli\/\d+\.\d+\.\d+ /u)
})

Given('テストスイートが、前回の CI の実行で成功している', function (this: CiWorld) {
  createDoubledWorkspace(this)
  runScript(this, 'libs/ci/bin/run-affected-tests.sh')
  assert.deepEqual({ status: this.last.status, lanes: workspace(this).statuses }, { status: 0, lanes: expected(() => 'success') }, this.last.stderr)
})

Given('テストスイートの入力が、前回の実行から変わっていない', function (this: CiWorld) {
  const { repository } = workspace(this)
  assert.deepEqual(Object.keys(LANES).map(name => readFileSync(laneSource(repository, name), 'utf8')), Object.keys(LANES).map(() => 'v0\n'))
})

Given('あるテストスイートが、前回の CI の実行で失敗している', function (this: CiWorld) {
  const current = createWorkspace(this)
  writeFile(current.failTest, 'fail\n')
  runScript(this, 'libs/ci/bin/run-affected-tests.sh')
  assert.deepEqual({ failed: this.last.status !== 0, lane: current.statuses['lane-flaky'] }, { failed: true, lane: 'failure' })
})

Given('開発者が、空の commit を 1 件追加して push している', function (this: CiWorld) {
  git(workspace(this).repository, ['commit', '-q', '--allow-empty', '-m', 'chore: empty'])
})

Given('開発者が、pecot-tools のテストスイートのソースを変更して push している', function (this: CiWorld) {
  const current = workspace(this)
  write(current, laneSource(current.repository, 'lane-tools'), 'v2\n')
  git(current.repository, ['add', '-A'])
  git(current.repository, ['commit', '-q', '-m', 'fix: lane-tools'])
})

Given('すべてのテストスイートの入力に宣言した環境変数の値が、前回の実行から変わっている', function (this: CiWorld) {
  const declared: unknown = JSON.parse(readFileSync(path.join(REPOSITORY, 'nx.json'), 'utf8'))
  assert.ok(JSON.stringify(declared).includes('{"env":"HOME"}'))
  this.environment['HOME'] = this.subdirectory('another-home')
})

Given('`aws --version` の出力のバージョンが、前回の実行から変わっている', function (this: CiWorld) {
  fakeAws(this, '2.0.1')
})

Given('lint が、前回の CI の実行で成功している', function (this: CiWorld) {
  createWorkspace(this)
  runScript(this, 'libs/ci/bin/run-affected-lint.sh lane-lint/src.txt')
  assert.deepEqual({ status: this.last.status, runs: lintRuns(this) }, { status: 0, runs: 1 }, this.last.stderr)
})

Given('lint が、前回の CI の実行で失敗している', function (this: CiWorld) {
  const current = createWorkspace(this)
  writeFile(current.failLint, 'fail\n')
  runScript(this, 'libs/ci/bin/run-affected-lint.sh lane-lint/src.txt')
  assert.deepEqual({ failed: this.last.status !== 0, runs: lintRuns(this) }, { failed: true, runs: 1 })
})

Given('開発者が、lint の対象のファイルを変更して push している', function (this: CiWorld) {
  const current = workspace(this)
  write(current, path.join(current.repository, 'lane-lint/src.txt'), 'v1\n')
})

for (const step of ['CI が、テストスイートを実行する', 'CI が、入力を変更せずに lint をもう一度実行する', 'CI が、lint を実行する']) {
  When(step, function (this: CiWorld, command: string) {
    runScript(this, command)
  })
}

Then('すべてのテストスイートが、実行されずに前回の結果を使用する', function (this: CiWorld) {
  assert.deepEqual({ status: this.last.status, lanes: normalized(workspace(this).statuses) }, { status: 0, lanes: expected(() => 'reused') }, this.last.stderr)
})

Then('テストスイートが、実行されずに前回の結果を使用する', function (this: CiWorld) {
  assert.deepEqual({ status: this.last.status, lanes: normalized(workspace(this).statuses) }, { status: 0, lanes: expected(() => 'reused') }, this.last.stderr)
})

Then('pecot-tools のテストスイートだけが実行され、ほかのテストスイートは前回の結果を使用する', function (this: CiWorld) {
  const lanes = expected(name => (name === 'lane-tools' ? 'success' : 'reused'))
  assert.deepEqual({ status: this.last.status, lanes: normalized(workspace(this).statuses) }, { status: 0, lanes }, this.last.stderr)
})

Then('pecot-tools のテストスイートだけが実行される', function (this: CiWorld) {
  const executed = Object.entries(normalized(workspace(this).statuses)).filter(([, status]) => status !== 'reused')
  assert.deepEqual({ status: this.last.status, executed }, { status: 0, executed: [['lane-tools', 'success']] }, this.last.stderr)
})

Then('ほかのテストスイートは、前回の結果を使用する', function (this: CiWorld) {
  const others = Object.entries(normalized(workspace(this).statuses)).filter(([name]) => name !== 'lane-tools')
  assert.deepEqual(others.map(([, status]) => status), others.map(() => 'reused'))
})

Then('すべてのテストスイートが実行される', function (this: CiWorld) {
  assert.deepEqual({ status: this.last.status, lanes: workspace(this).statuses }, { status: 0, lanes: expected(() => 'success') }, this.last.stderr)
})

Then('そのテストスイートが実行され、0 以外の終了コードで終了する', function (this: CiWorld) {
  assert.deepEqual({ failed: this.last.status !== 0, lane: workspace(this).statuses['lane-flaky'] }, { failed: true, lane: 'failure' })
})

Then('lint が、実行されずに前回の結果を使用する', function (this: CiWorld) {
  assert.deepEqual({ status: this.last.status, runs: lintRuns(this) }, { status: 0, runs: 1 }, this.last.stderr)
})

Then('lint が実行される', function (this: CiWorld) {
  assert.deepEqual({ status: this.last.status, runs: lintRuns(this) }, { status: 0, runs: 2 }, this.last.stderr)
})

Then('lint が実行され、0 以外の終了コードで終了する', function (this: CiWorld) {
  assert.deepEqual({ failed: this.last.status !== 0, runs: lintRuns(this) }, { failed: true, runs: 2 })
})
