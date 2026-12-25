/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリと、プラグインのリリースの処理のファイル */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { REPO_ROOT } from '../../../../../libs/scenario-runs/src/cucumber/run-directory.js'

const PLUGIN_PATH = 'plugins/pecot-visual'
const PLUGIN_ROOT = path.join(REPO_ROOT, PLUGIN_PATH)
const FIXTURES = path.join(PLUGIN_ROOT, 'cli/tests/release/fixtures')
const EXCEPTIONS_FILE = path.join(PLUGIN_ROOT, 'cli/src/audit-exceptions.json')
const ADVISORY_PATH = '/-/npm/v1/security/advisories/bulk'
// 接続を拒否するアドレス。解放した一時のポートは、ほかのプロセスが使用すると接続を拒否しない
const CLOSED_REGISTRY = 'http://127.0.0.1:1'
// gh の -R の値は origin の URL から決まるので、実在しない owner と名前の URL を登録する
const ORIGIN_SLUG = 'acme-labs/example-repo'
const ESLINT_PACKAGES: readonly string[] = ['_shared', 'slidev-pages-lint', 'text-constraints', 'validate-references']
const MISMATCHED_FINGERPRINT = 'f'.repeat(64)

// 脆弱性の確認は、既知の advisory を持つ minimist を先に問い合わせる。脆弱性の情報を提供するレジストリの応答には、この advisory を含める
const CANARY = { minimist: [{ id: 1_097_678, url: 'https://github.com/advisories/GHSA-xvch-5gv4-984h', title: 'Prototype Pollution in minimist', severity: 'critical', vulnerable_versions: '>=1.0.0 <1.2.6' }] }
const LODASH_HIGH = { id: 1523, url: 'https://github.com/advisories/GHSA-p6mc-m468-83gw', title: 'Prototype Pollution in lodash', severity: 'high', vulnerable_versions: '<4.17.19' }
const LODASH_MODERATE = { id: 1065, url: 'https://github.com/advisories/GHSA-29mw-wpgm-hmr9', title: 'Regular Expression Denial of Service (ReDoS) in lodash', severity: 'moderate', vulnerable_versions: '<4.17.21' }
const PICOMATCH = {
  version: '4.0.7',
  resolved: 'https://registry.npmjs.org/picomatch/-/picomatch-4.0.7.tgz',
  integrity: 'sha512-qcJu88Q2IWqJsDD529JKMdwGm/dvInW4HvQnRwiH9JtihJvzGOscDtHE3x1pBKeUOTysQ8kVmLnJ2kJu7yhcGA==',
}

// 引数を calls.log に 1 行ずつ記録する
const GH_TEST_DOUBLE = `#!/bin/bash
printf '%s\\n' "$*" >> "$GH_TEST_DOUBLE_DIR/calls.log"
exit 0
`

// npm の実物に、install のときだけ、Scenario の間で共有するキャッシュを指定する。依存の解決は実物のレジストリで行う
const NPM_WRAPPER = `#!/bin/bash
case "$1" in
    install) exec "$REAL_NPM" "$@" "--cache=$NPM_SHARED_CACHE" --prefer-offline ;;
esac
exec "$REAL_NPM" "$@"
`

const PUBLISH_INPUTS = [
  `${PLUGIN_PATH}/assets/drawio-icons`,
  `${PLUGIN_PATH}/assets/slidev/runtime`,
  `${PLUGIN_PATH}/assets/slidev/package.json`,
  `${PLUGIN_PATH}/assets/slidev/deck-lint.config.js`,
  `${PLUGIN_PATH}/assets/slidev/deck-lint.env.config.js`,
  `${PLUGIN_PATH}/assets/slidev/THEME.md`,
  ...ESLINT_PACKAGES.map(name => `${PLUGIN_PATH}/assets/slidev/scripts/eslint/${name}`),
  `${PLUGIN_PATH}/.claude-plugin`,
  `${PLUGIN_PATH}/cli/src/pnpm-lib.sh`,
  `${PLUGIN_PATH}/cli/package.json`,
  `${PLUGIN_PATH}/cli/src/self-exec.mjs`,
  `${PLUGIN_PATH}/cli/bin`,
  `${PLUGIN_PATH}/cli/docs`,
  `${PLUGIN_PATH}/cli/src/audit-exceptions.json`,
  `${PLUGIN_PATH}/cli/src/audit-canary`,
  'libs/text-rules/package.json',
  'libs/ci/bin/attach-mcp-tgz.sh',
  'libs/ci/bin/origin-slug.mjs',
  'libs/ci/src/mcp-publish-common.sh',
  'LICENSE',
  'pnpm-workspace.yaml',
]

// git が追跡しない build の結果。リリースの処理は、build 済みのディレクトリを npm パッケージに入れる
const BUILT_DIRECTORIES = [
  `${PLUGIN_PATH}/cli/dist`,
  ...ESLINT_PACKAGES.map(name => `${PLUGIN_PATH}/assets/slidev/scripts/eslint/${name}/dist`),
  'libs/text-rules/dist',
]

interface CommandResult {
  status: number
  output: string
}

interface ReleaseState {
  // 脆弱性の確認の時点で解決した依存の指紋
  auditedFingerprint: string
  // 脆弱性の情報を取得するレジストリの応答
  advisories: Readonly<Record<string, unknown>>
  registry: string | undefined
  // npm パッケージと一緒に install されるパッケージと、pecot-visual が実行時に install するパッケージの定義
  distribution: string
  runtime: string
  plansDirectory: string
  // リリースの処理を実行する、一時ディレクトリの git のリポジトリ
  repository: string
  ghDirectory: string
  // コマンドの終了コード。シグナルで終了したときは -1
  status: number
  output: string
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readJson(file: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!isRecord(parsed)) throw new TypeError(`オブジェクトではない: ${file}`)
  return parsed
}

// 脆弱性の確認が記録する、依存の指紋と脆弱性の件数
function auditedTree(fingerprint: string): Readonly<Record<string, unknown>> {
  return { fingerprint, total: 1, vulnerabilities: { critical: 0, high: 0, moderate: 0, low: 0, info: 0 }, excepted: [] }
}

const states = new WeakMap<AssertWorld, ReleaseState>()

function stateOf(world: AssertWorld): ReleaseState {
  const existing = states.get(world)
  if (existing !== undefined) return existing
  const created: ReleaseState = {
    advisories: CANARY,
    registry: undefined,
    distribution: copyFixture(world, 'audit', 'distribution'),
    runtime: copyFixture(world, 'audit-runtime', 'runtime'),
    plansDirectory: path.join(world.runDirectory, 'no-version-plans'),
    repository: '',
    auditedFingerprint: '',
    ghDirectory: path.join(world.runDirectory, 'gh'),
    status: -1,
    output: '',
  }
  states.set(world, created)
  return created
}

// fixture は、Dependabot が依存の定義として読まない名前で保存されている。npm が読む名前で写す
function copyFixture(world: AssertWorld, fixture: string, name: string): string {
  const directory = path.join(world.runDirectory, name)
  mkdirSync(directory, { recursive: true })
  cpSync(path.join(FIXTURES, fixture, 'package.fixture.json'), path.join(directory, 'package.json'))
  cpSync(path.join(FIXTURES, fixture, 'npm-shrinkwrap.fixture.json'), path.join(directory, 'npm-shrinkwrap.json'))
  return directory
}

// hook から実行されたときの GIT_DIR などを、一時ディレクトリのリポジトリの操作に引き継がない
function baseEnvironment(): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {}
  for (const [name, value] of Object.entries(process.env)) {
    if (name === 'NX_DRY_RUN' || name === 'PECOT_RELEASE_TEST_NPM_CACHE' || name.startsWith('GIT_') || name.startsWith('PECOTV_AUDIT_')) continue
    Object.assign(environment, { [name]: value })
  }
  return {
    ...environment,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  }
}

function git(repository: string, ...arguments_: readonly string[]): string {
  return execFileSync('git', ['-C', repository, ...arguments_], { env: baseEnvironment(), encoding: 'utf8' })
}

function findCommand(name: string): string {
  const directories = (process.env['PATH'] ?? '').split(path.delimiter)
  for (const directory of directories) {
    const candidate = path.join(directory, name)
    if (directory !== '' && existsSync(candidate)) return candidate
  }
  throw new Error(`${name} が PATH に無い`)
}

// npm audit が脆弱性の情報を取得する API だけに応答するレジストリを、Scenario の間だけ起動する
async function startRegistry(world: AssertWorld, advisories: Readonly<Record<string, unknown>>): Promise<string> {
  const server = http.createServer((request, response) => {
    request.resume()
    request.on('end', () => {
      const isAdvisoryRequest = request.url === ADVISORY_PATH
      response.writeHead(isAdvisoryRequest ? 200 : 404, { 'content-type': 'application/json' })
      response.end(isAdvisoryRequest ? JSON.stringify(advisories) : '{}')
    })
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  world.afterScenario.push(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve()
      })
    })
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('レジストリのポートを取得できない')
  return `http://127.0.0.1:${String(address.port)}`
}

// When の doc string のコマンドの行を、指定したディレクトリで実行する。レジストリがこのプロセスで応答するので、終了を待つ間もイベントループを止めない
async function runScript(world: AssertWorld, commandLine: string, cwd: string, environment: NodeJS.ProcessEnv): Promise<CommandResult> {
  const script = path.join(world.runDirectory, 'command.sh')
  writeFileSync(script, `${commandLine.trim()}\n`)
  const child = spawn('bash', [script], { cwd, env: { ...baseEnvironment(), ...environment }, stdio: ['ignore', 'pipe', 'pipe'] })
  const chunks: string[] = []
  const collect = (chunk: string): void => {
    chunks.push(chunk)
  }
  child.stdout.setEncoding('utf8').on('data', collect)
  child.stderr.setEncoding('utf8').on('data', collect)
  const status = await new Promise<number>((resolve, reject) => {
    child.on('error', reject)
    child.on('close', (code) => {
      resolve(code ?? -1)
    })
  })
  return { status, output: chunks.join('') }
}

async function runCommandLine(world: AssertWorld, commandLine: string, cwd: string, environment: NodeJS.ProcessEnv): Promise<void> {
  const state = stateOf(world)
  world.commands.push(commandLine.trim())
  const result = await runScript(world, commandLine, cwd, environment)
  state.status = result.status
  state.output = result.output
  world.attach(state.output, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
}

// gh をテストダブルに置き換え、npm の実物で依存を解決して、リリースの処理を実行する
async function runPublish(world: AssertWorld, commandLine: string): Promise<CommandResult> {
  const state = stateOf(world)
  const binDirectory = path.join(world.runDirectory, 'bin')
  mkdirSync(binDirectory, { recursive: true })
  const commands = new Map([['gh', GH_TEST_DOUBLE], ['npm', NPM_WRAPPER]])
  for (const [name, script] of commands) {
    writeFileSync(path.join(binDirectory, name), script)
    chmodSync(path.join(binDirectory, name), 0o755)
  }
  return await runScript(world, commandLine, state.repository, {
    PATH: `${binDirectory}${path.delimiter}${process.env['PATH'] ?? ''}`,
    REAL_NPM: findCommand('npm'),
    NPM_SHARED_CACHE: path.join(tmpdir(), 'pecot-visual-features-npm-cache'),
    GH_TEST_DOUBLE_DIR: state.ghDirectory,
    PECOTV_AUDIT_RECORD: path.join(world.runDirectory, 'audit-record.json'),
  })
}

function assertExit(world: AssertWorld, status: string): void {
  const state = stateOf(world)
  assert.equal(state.status, Number(status), state.output)
}

function assertOutputIncludes(world: AssertWorld, ...texts: readonly string[]): void {
  const { output } = stateOf(world)
  for (const text of texts) assert.ok(output.includes(text), `「${text}」が出力に無い\n${output}`)
}

Given(/^`\.nx\/version-plans` に、pecot-visual の version plan がある$/, function (this: AssertWorld) {
  const state = stateOf(this)
  state.plansDirectory = path.join(this.runDirectory, 'version-plans')
  mkdirSync(state.plansDirectory, { recursive: true })
  writeFileSync(path.join(state.plansDirectory, 'release.md'), '---\npecot-visual: patch\n---\n\nシナリオの version plan。\n')
})

Given(/^pecot-visual の npm パッケージと一緒にインストールされるパッケージ(?:のうち 1 件)?が、重大度が high の脆弱性を持つ$/, function (this: AssertWorld) {
  stateOf(this).advisories = { ...CANARY, lodash: [LODASH_HIGH] }
})

Given('pecot-visual の npm パッケージと一緒にインストールされるパッケージが、重大度が moderate の脆弱性だけを持つ', function (this: AssertWorld) {
  stateOf(this).advisories = { ...CANARY, lodash: [LODASH_MODERATE] }
})

Given(/^pecot-visual が実行時にインストールするパッケージの `picomatch` に、重大度が high の advisory `([^`]+)` がある$/, function (this: AssertWorld, advisory: string) {
  const state = stateOf(this)
  const manifest = { name: 'pecotv-audit-runtime-picomatch', version: '0.0.0', private: true, dependencies: { picomatch: PICOMATCH.version } }
  writeFileSync(path.join(state.runtime, 'package.json'), `${JSON.stringify(manifest, undefined, 2)}\n`)
  const lock = {
    name: manifest.name,
    version: manifest.version,
    lockfileVersion: 3,
    requires: true,
    packages: {
      '': { name: manifest.name, version: manifest.version, dependencies: manifest.dependencies },
      'node_modules/picomatch': { ...PICOMATCH, license: 'MIT' },
    },
  }
  writeFileSync(path.join(state.runtime, 'npm-shrinkwrap.json'), `${JSON.stringify(lock, undefined, 2)}\n`)
  const picomatch = { id: 1_112_000, url: `https://github.com/advisories/${advisory}`, title: 'picomatch: ReDoS', severity: 'high', vulnerable_versions: '<=4.0.7' }
  state.advisories = { ...CANARY, picomatch: [picomatch] }
})

Given('ほかに、重大度が high 以上の脆弱性がない', function (this: AssertWorld) {
  const names = Object.keys(stateOf(this).advisories)
  assert.deepEqual(new Set(names), new Set(['minimist', 'picomatch']))
})

Given(/^例外のリスト（`audit-exceptions\.json`）に、`([^`]+)` の `([^`]+)` が登録されている$/, function (this: AssertWorld, packageName: string, advisory: string) {
  const exceptions = readJson(EXCEPTIONS_FILE)['exceptions']
  assert.ok(Array.isArray(exceptions))
  assert.ok(exceptions.some(entry => isRecord(entry) && entry['advisory'] === advisory && entry['package'] === packageName), JSON.stringify(exceptions))
})

Given('脆弱性の情報を取得する npm のレジストリが、接続を拒否する', function (this: AssertWorld) {
  stateOf(this).registry = CLOSED_REGISTRY
})

Given('脆弱性の情報を取得する npm のレジストリが、どのパッケージにも脆弱性を返さない', function (this: AssertWorld) {
  stateOf(this).advisories = {}
})

When(/^`(?:release|publish-npm)\.yml` が `bash plugins\/pecot-visual\/cli\/bin\/audit-mcp-dist\.sh(?: --dev)?` を実行する$/, async function (this: AssertWorld, commandLine: string) {
  const state = stateOf(this)
  await runCommandLine(this, commandLine, REPO_ROOT, {
    DIST: state.distribution,
    RUNTIME_DIST: state.runtime,
    PLANS_DIR: state.plansDirectory,
    REGISTRY: state.registry ?? await startRegistry(this, state.advisories),
    // リポの記録と、利用者の npm のキャッシュを使用しない。npm audit のキャッシュは、同じ advisory の重大度を前の実行の値で返す
    PECOTV_AUDIT_RECORD: path.join(this.runDirectory, 'audit-record.json'),
    npm_config_cache: path.join(this.runDirectory, 'npm-cache'),
  })
})

Then(/^終了コードが (\d+) になる$/, function (this: AssertWorld, status: string) {
  assertExit(this, status)
})

Then('脆弱性のあるパッケージの名前と、advisory の ID が表示される', function (this: AssertWorld) {
  assertOutputIncludes(this, 'lodash (high)', 'GHSA-p6mc-m468-83gw')
})

Then(/^終了コードが (\d+) になり、除外した advisory の ID とパッケージの名前が表示される$/, function (this: AssertWorld, status: string) {
  assertExit(this, status)
  assertOutputIncludes(this, '例外適用: GHSA-fc5q-39xc-vjpf picomatch (high)')
})

Then(/^終了コードが (\d+) になり、moderate の脆弱性があるパッケージの件数が表示される$/, function (this: AssertWorld, status: string) {
  assertExit(this, status)
  assertOutputIncludes(this, 'moderate 1', 'high 0')
})

Then(/^終了コードが (\d+) になり、警告に、high 以上の脆弱性のあるパッケージの件数として 1 件と表示される$/, function (this: AssertWorld, status: string) {
  assertExit(this, status)
  assertOutputIncludes(this, 'WARNING: 配布ツリー: high 以上の脆弱なパッケージ 1 件')
})

Then(/^終了コードが (\d+) になり、「([^」]+)」と表示される$/, function (this: AssertWorld, status: string, text: string) {
  assertExit(this, status)
  assertOutputIncludes(this, text)
})

// pecot-visual のリリースの処理に必要なファイルだけを持つ git のリポジトリを、実行のディレクトリに作成する
Given(/^pecot-visual の版が、([\d.]+) になっている$/, function (this: AssertWorld, version: string) {
  const state = stateOf(this)
  state.repository = path.join(this.runDirectory, 'repository')
  mkdirSync(path.join(state.ghDirectory), { recursive: true })
  writeFileSync(path.join(state.ghDirectory, 'calls.log'), '')
  mkdirSync(state.repository, { recursive: true })
  execFileSync('git', ['init', '--quiet', '--initial-branch=main', state.repository], { env: baseEnvironment() })
  git(state.repository, 'remote', 'add', 'origin', `https://github.com/${ORIGIN_SLUG}.git`)
  // 脆弱性の確認は、リリースのコミットの親で実行される
  git(state.repository, 'commit', '--quiet', '--allow-empty', '--message', 'リリースの前')
  const tracked = execFileSync('git', ['-C', REPO_ROOT, 'ls-files', '-z', '--', ...PUBLISH_INPUTS], { env: baseEnvironment(), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const files = tracked.split('\0').filter(name => name !== '')
  for (const file of files) {
    mkdirSync(path.dirname(path.join(state.repository, file)), { recursive: true })
    cpSync(path.join(REPO_ROOT, file), path.join(state.repository, file))
  }
  for (const directory of BUILT_DIRECTORIES) {
    const source = path.join(REPO_ROOT, directory)
    assert.ok(existsSync(source), `${source} が無い。先に pnpm exec nx run-many -t build-cli build-slidev -p pecot-visual を実行する`)
    cpSync(source, path.join(state.repository, directory), { recursive: true })
  }
  const manifestPath = path.join(state.repository, PLUGIN_PATH, '.claude-plugin/plugin.json')
  writeFileSync(manifestPath, `${JSON.stringify({ ...readJson(manifestPath), version }, undefined, 2)}\n`)
  git(state.repository, 'add', '--all', '--force')
  git(state.repository, 'commit', '--quiet', '--message', 'リリースの対象')
  // リリースの処理が pnpm-workspace.yaml を読むのに使用する yaml の解決元。コミットの後に置く
  symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(state.repository, 'node_modules'))
})

Given(/^HEAD に、タグ `([^`]+)` と、そのタグの Release がある$/, function (this: AssertWorld, tag: string) {
  git(stateOf(this).repository, 'tag', tag, 'HEAD')
})

// 確認の時点の依存の指紋は、同じリポジトリで依存を解決して求める。確認を省略した記録を渡すと、dry-run が指紋を表示する
Given(/^HEAD の親のコミットで、リリースの前の脆弱性の確認（`audit-mcp-dist\.sh`）が正常終了している$/, async function (this: AssertWorld) {
  const state = stateOf(this)
  const recordPath = path.join(this.runDirectory, 'audit-record.json')
  const parent = git(state.repository, 'rev-parse', 'HEAD^').trim()
  execFileSync('node', [path.join(REPO_ROOT, PLUGIN_PATH, 'cli/bin/audit-record.mjs'), 'write', recordPath, 'skipped', parent], { env: baseEnvironment() })
  const resolved = await runPublish(this, `bash ${PLUGIN_PATH}/cli/bin/publish-mcp-dist.sh --dry-run --skip-build`)
  const fingerprint = /^==> 配布ツリーの指紋: ([0-9a-f]{64})$/m.exec(resolved.output)?.[1]
  assert.ok(fingerprint !== undefined, resolved.output)
  state.auditedFingerprint = fingerprint
  const record = {
    head: parent,
    registry: 'https://registry.npmjs.org/',
    createdAt: new Date().toISOString(),
    dist: auditedTree(state.auditedFingerprint),
    runtime: auditedTree('1'.repeat(64)),
  }
  writeFileSync(recordPath, `${JSON.stringify(record, undefined, 2)}\n`)
})

// npm に公開せず、確認の時点の記録の指紋を、今の npm のレジストリで解決した依存の指紋と異なる値に書き換える
Given('確認の後に、一緒にインストールされるパッケージの新しいバージョンが npm に公開され、インストールされるバージョンが変わった', function (this: AssertWorld) {
  const recordPath = path.join(this.runDirectory, 'audit-record.json')
  const record = readJson(recordPath)
  assert.ok(isRecord(record['dist']))
  writeFileSync(recordPath, `${JSON.stringify({ ...record, dist: { ...record['dist'], fingerprint: MISMATCHED_FINGERPRINT } }, undefined, 2)}\n`)
})

When(/^`release\.yml` が `bash plugins\/pecot-visual\/cli\/bin\/publish-mcp-dist\.sh` を実行する$/, async function (this: AssertWorld, commandLine: string) {
  const state = stateOf(this)
  this.commands.push(commandLine.trim())
  const result = await runPublish(this, commandLine)
  state.status = result.status
  state.output = result.output
  this.attach(state.output, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
})

// 記録の指紋だけが異なることを、配布ツリーの指紋が確認の時点の指紋と同じことで確認する
Then('比較した配布ツリーの指紋が、確認の時点の指紋と一致する', function (this: AssertWorld) {
  const state = stateOf(this)
  assertOutputIncludes(this, `監査 ${MISMATCHED_FINGERPRINT} / 配布 ${state.auditedFingerprint}`)
})

Then(/^Release に npm パッケージが添付されず、`publish-npm\.yml` も起動されない$/, function (this: AssertWorld) {
  const calls = readFileSync(path.join(stateOf(this).ghDirectory, 'calls.log'), 'utf8').split('\n').filter(line => line !== '')
  assert.deepEqual(calls.filter(call => call.startsWith('release upload') || call.startsWith('workflow run')), [], calls.join('\n'))
})
