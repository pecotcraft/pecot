/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'

import { Given, Then, When } from '@cucumber/cucumber'

import type { World } from '@cucumber/cucumber'

import { createPublishRepository, isRecord, isSystem, readJson, REPO_ROOT, resultOf, runPublish, runShell, stateOf, writeJson } from './mcp-release-repository.ts'
import type { CommandResult } from './mcp-release-repository.ts'
import { literal } from './world.ts'
import type { CiWorld } from './world.ts'

const FIXTURES = path.join(REPO_ROOT, 'libs/ci/tests/fixtures')
const EXCEPTIONS_FILE = path.join(REPO_ROOT, 'libs/ci/src/audit-exceptions.json')
const ADVISORY_PATH = '/-/npm/v1/security/advisories/bulk'
// 接続を拒否するアドレス。解放した一時のポートは、ほかのプロセスが使用すると接続を拒否しない
const CLOSED_REGISTRY = 'http://127.0.0.1:1'
const CANARY_PACKAGE = 'minimist'
const VULNERABLE_ADVISORY = 'GHSA-p6mc-m468-83gw'

type Advisories = Readonly<Record<string, unknown>>

// 脆弱性の確認は、既知の advisory を持つ minimist を先に問い合わせる。脆弱性の情報を提供するレジストリの応答には、この advisory を含める
const MINIMIST_CRITICAL = { id: 1_097_678, url: 'https://github.com/advisories/GHSA-xvch-5gv4-984h', title: 'Prototype Pollution in minimist', severity: 'critical' }
const CANARY: Advisories = { [CANARY_PACKAGE]: [{ ...MINIMIST_CRITICAL, vulnerable_versions: '>=1.0.0 <1.2.6' }] }
const LODASH_HIGH = { id: 1523, url: `https://github.com/advisories/${VULNERABLE_ADVISORY}`, title: 'Prototype Pollution in lodash', severity: 'high', vulnerable_versions: '<4.17.19' }
const LODASH_MODERATE = { id: 1065, url: 'https://github.com/advisories/GHSA-29mw-wpgm-hmr9', title: 'Regular Expression Denial of Service (ReDoS) in lodash', severity: 'moderate', vulnerable_versions: '<4.17.21' }
const VITE_ADVISORY = 'GHSA-93m4-6634-74q7'
const VITE_HIGH = { source: 1_108_000, url: `https://github.com/advisories/${VITE_ADVISORY}`, title: 'vite allows server.fs.deny bypass', severity: 'high' }
const PICOMATCH = {
  version: '4.0.7',
  resolved: 'https://registry.npmjs.org/picomatch/-/picomatch-4.0.7.tgz',
  integrity: 'sha512-qcJu88Q2IWqJsDD529JKMdwGm/dvInW4HvQnRwiH9JtihJvzGOscDtHE3x1pBKeUOTysQ8kVmLnJ2kJu7yhcGA==',
}

interface AuditState {
  // 脆弱性の情報を取得するレジストリが、問い合わせのパッケージの名前から応答を決める
  respond: (names: readonly string[]) => Advisories
  // 脆弱性があると応答したパッケージの名前
  vulnerable: string
  // npm パッケージと一緒にインストールされるパッケージと、pecot-visual が実行時にインストールするパッケージの定義
  distribution: string
  runtime: string
  plansDirectory: string
}

const states = new WeakMap<World, AuditState>()

function auditOf(world: World): AuditState {
  const existing = states.get(world)
  if (existing !== undefined) return existing
  const { root } = stateOf(world)
  const created: AuditState = {
    respond: () => CANARY,
    vulnerable: '',
    distribution: copyFixture(root, 'audit', 'distribution'),
    runtime: copyFixture(root, 'audit-runtime', 'runtime'),
    plansDirectory: path.join(root, 'no-version-plans'),
  }
  states.set(world, created)
  return created
}

// fixture は、Dependabot が依存の定義として読まない名前で保存されている。npm が読む名前で写す
function copyFixture(root: string, fixture: string, name: string): string {
  const directory = path.join(root, name)
  mkdirSync(directory, { recursive: true })
  cpSync(path.join(FIXTURES, fixture, 'package.fixture.json'), path.join(directory, 'package.json'))
  cpSync(path.join(FIXTURES, fixture, 'package-lock.fixture.json'), path.join(directory, 'package-lock.json'))
  return directory
}

// npm が脆弱性の情報を問い合わせるパッケージの名前。本文は gzip で圧縮されて届く
function requestedNames(body: Buffer, encoding: string | undefined): readonly string[] {
  if (body.length === 0) return []
  const parsed: unknown = JSON.parse((encoding === 'gzip' ? gunzipSync(body) : body).toString('utf8'))
  return isRecord(parsed) ? Object.keys(parsed) : []
}

// npm audit が脆弱性の情報を取得する API だけに応答するレジストリを、Scenario の間だけ起動する
async function startRegistry(world: World): Promise<string> {
  const audit = auditOf(world)
  const server = http.createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => {
      chunks.push(chunk)
    })
    request.on('end', () => {
      const isAdvisoryRequest = request.url === ADVISORY_PATH
      const advisories = isAdvisoryRequest ? audit.respond(requestedNames(Buffer.concat(chunks), request.headers['content-encoding'])) : {}
      response.writeHead(isAdvisoryRequest ? 200 : 404, { 'content-type': 'application/json' })
      response.end(JSON.stringify(advisories))
    })
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  stateOf(world).cleanups.push(async () => {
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

// リリースの処理が脆弱性の情報を取得するレジストリを、テストダブルにする
export async function useAdvisoryRegistry(world: World): Promise<string> {
  const state = stateOf(world)
  state.registry ??= await startRegistry(world)
  return state.registry
}

// リリースのタグのある HEAD で脆弱性を確認し、結果の記録を作成する。脆弱性の情報だけを、テストダブルのレジストリから取得する
export async function runReleaseAudit(world: World, plugin: string): Promise<void> {
  const { repository } = stateOf(world)
  mkdirSync(path.join(repository, '.nx/version-plans'), { recursive: true })
  const audited = await runShell(world, `bash libs/ci/bin/audit-mcp-dist.sh --plugin=${plugin}`, repository, { PECOT_AUDIT_REGISTRY: await useAdvisoryRegistry(world) })
  assert.equal(audited.status, 0, audited.output)
  world.attach(audited.output, 'text/plain')
}

// ほかのパッケージが依存しないパッケージ。npm は、脆弱性のあるパッケージに依存するパッケージも件数に数える
const TOP_LEVEL_PACKAGE = '@modelcontextprotocol/server'

// 問い合わせのうち 1 件だけが、すべてのバージョンに脆弱性を持つと応答する
function vulnerableFirst(world: World, severity: string): (names: readonly string[]) => Advisories {
  return (names) => {
    if (names.includes(CANARY_PACKAGE)) return CANARY
    const name = names.includes(TOP_LEVEL_PACKAGE) ? TOP_LEVEL_PACKAGE : names.toSorted((left, right) => left.localeCompare(right))[0]
    if (name === undefined) return {}
    auditOf(world).vulnerable = name
    return { [name]: [{ id: 1523, url: `https://github.com/advisories/${VULNERABLE_ADVISORY}`, title: `Vulnerability in ${name}`, severity, vulnerable_versions: '>=0.0.0' }] }
  }
}

// npm のテストダブルの audit の応答。脆弱性の確認が先に問い合わせる minimist の advisory を、いつも含める
export function respondAudit(world: World, response: Readonly<{ failure: string } | { advisories: Advisories }>): void {
  const answered = 'failure' in response ? response : { advisories: { [CANARY_PACKAGE]: MINIMIST_CRITICAL, ...response.advisories } }
  writeJson(path.join(stateOf(world).npmDirectory, 'audit.json'), answered)
}

Given(/^`\.nx\/version-plans` に、pecot-visual の version plan がある$/, function (this: World) {
  const audit = auditOf(this)
  if (isSystem(this)) createPublishRepository(this, 'pecot-visual')
  audit.plansDirectory = isSystem(this) ? path.join(stateOf(this).repository, '.nx/version-plans') : path.join(stateOf(this).root, 'version-plans')
  mkdirSync(audit.plansDirectory, { recursive: true })
  writeFileSync(path.join(audit.plansDirectory, 'release.md'), '---\npecot-visual: patch\n---\n\nシナリオの version plan。\n')
})

Given(/^pecot-visual の npm パッケージと一緒にインストールされるパッケージ(?:のうち 1 件)?が、重大度が high の脆弱性を持つ$/, function (this: World) {
  auditOf(this).respond = () => ({ ...CANARY, lodash: [LODASH_HIGH] })
})

Given('pecot-visual の npm パッケージと一緒にインストールされるパッケージが、重大度が moderate の脆弱性だけを持つ', function (this: World) {
  auditOf(this).respond = () => ({ ...CANARY, lodash: [LODASH_MODERATE] })
})

Given(/^pecot-(?:tools|workflow) の npm パッケージと一緒にインストールされるパッケージ(?:のうち 1 件)?が、重大度が high の脆弱性を持つ$/, function (this: World) {
  auditOf(this).respond = vulnerableFirst(this, 'high')
})

Given('pecot-tools の npm パッケージと一緒にインストールされるパッケージが、重大度が moderate の脆弱性だけを持つ', function (this: World) {
  auditOf(this).respond = vulnerableFirst(this, 'moderate')
})

Given(/^pecot-visual が実行時にインストールするパッケージの `picomatch` に、重大度が high の advisory `([^`]+)` がある$/, function (this: World, advisory: string) {
  const audit = auditOf(this)
  const manifest = { name: 'pecotv-audit-runtime-picomatch', version: '0.0.0', private: true, dependencies: { picomatch: PICOMATCH.version } }
  writeJson(path.join(audit.runtime, 'package.json'), manifest)
  writeJson(path.join(audit.runtime, 'package-lock.json'), {
    name: manifest.name,
    version: manifest.version,
    lockfileVersion: 3,
    requires: true,
    packages: {
      '': { name: manifest.name, version: manifest.version, dependencies: manifest.dependencies },
      'node_modules/picomatch': { ...PICOMATCH, license: 'MIT' },
    },
  })
  const picomatch = { id: 1_112_000, url: `https://github.com/advisories/${advisory}`, title: 'picomatch: ReDoS', severity: 'high', vulnerable_versions: '<=4.0.7' }
  audit.respond = () => ({ ...CANARY, picomatch: [picomatch] })
})

Given(literal('重大度が high の advisory が、pecot-visual が実行時にインストールする `vite` で公開されている'), function (this: World) {
  respondAudit(this, { advisories: { vite: VITE_HIGH } })
})

// npm の実物が、接続を拒否されたときに出力するメッセージ
Given(literal('npm のレジストリに接続できず、`npm audit` が `ECONNREFUSED` のエラーで終了する'), function (this: World) {
  respondAudit(this, { failure: 'request to https://registry.npmjs.org/-/npm/v1/security/advisories/bulk failed, reason: connect ECONNREFUSED 127.0.0.1:443' })
})

Given('ほかに、重大度が high 以上の脆弱性がない', function (this: World) {
  const advised = Object.keys(auditOf(this).respond([]))
  assert.deepEqual(new Set(advised), new Set([CANARY_PACKAGE, 'picomatch']))
})

Given(/^例外のリスト（`audit-exceptions\.json`）に、`([^`]+)` の `([^`]+)` が登録されている$/, function (this: World, packageName: string, advisory: string) {
  const exceptions = readJson(EXCEPTIONS_FILE)['exceptions']
  assert.ok(Array.isArray(exceptions))
  assert.ok(exceptions.some(entry => isRecord(entry) && entry['advisory'] === advisory && entry['package'] === packageName), JSON.stringify(exceptions))
})

Given('脆弱性の情報を取得する npm のレジストリが、接続を拒否する', function (this: World) {
  stateOf(this).registry = CLOSED_REGISTRY
})

Given('脆弱性の情報を取得する npm のレジストリが、どのパッケージにも脆弱性を返さない', function (this: World) {
  auditOf(this).respond = () => ({})
})

// 依存の定義の fixture とレジストリのテストダブルを指定して、このリポジトリの処理を、npm の実物で実行する
async function runFixtureAudit(world: World, commandLine: string): Promise<CommandResult> {
  const audit = auditOf(world)
  const state = stateOf(world)
  const result = await runShell(world, commandLine, REPO_ROOT, {
    DIST: audit.distribution,
    RUNTIME_DIST: audit.runtime,
    PLANS_DIR: audit.plansDirectory,
    REGISTRY: await useAdvisoryRegistry(world),
    // リポの記録を変更しない
    PECOT_AUDIT_RECORD: path.join(state.root, 'audit-record.json'),
  })
  state.result = result
  world.attach(result.output, 'text/plain')
  return result
}

When(/^`(?:release|publish-npm)\.yml` が `bash libs\/ci\/bin\/audit-mcp-dist\.sh --plugin=pecot-visual(?: --dev)?` を実行する$/, async function (this: CiWorld, commandLine: string) {
  const { status, output } = isSystem(this) ? await runPublish(this, 'pecot-visual', commandLine) : await runFixtureAudit(this, commandLine)
  this.runs.push({ status, stdout: output, stderr: '' })
})

function assertExit(world: World, status: string): void {
  assert.equal(resultOf(world).status, Number(status), resultOf(world).output)
}

function assertOutputIncludes(world: World, ...texts: readonly string[]): void {
  const { output } = resultOf(world)
  for (const text of texts) assert.ok(output.includes(text), `「${text}」が出力に無い\n${output}`)
}

Then('脆弱性のあるパッケージの名前と、advisory の ID が表示される', function (this: World) {
  assertOutputIncludes(this, 'lodash (high)', VULNERABLE_ADVISORY)
})

Then(literal('`vite` と、advisory の ID が表示される'), function (this: World) {
  assertOutputIncludes(this, 'vite (high)', VITE_ADVISORY)
})

Then('失敗として終了し、脆弱性のあるパッケージの名前と、advisory の ID がログに表示される', function (this: World) {
  assert.notEqual(resultOf(this).status, 0, resultOf(this).output)
  const { vulnerable } = auditOf(this)
  assert.notEqual(vulnerable, '')
  assertOutputIncludes(this, `${vulnerable} (high)`, VULNERABLE_ADVISORY)
})

Then('リリースが続行され、moderate の脆弱性があるパッケージの件数がログに表示される', function (this: World) {
  assertExit(this, '0')
  assertOutputIncludes(this, 'moderate 1', 'high 0')
})

Then('失敗として終了し、脆弱性の情報を取得できなかったことがログに表示される', function (this: World) {
  assert.notEqual(resultOf(this).status, 0, resultOf(this).output)
  assertOutputIncludes(this, '監査未実施のため中止')
})

Then(/^終了コードが (\d+) になり、除外した advisory の ID とパッケージの名前が表示される$/, function (this: World, status: string) {
  assertExit(this, status)
  assertOutputIncludes(this, '例外適用: GHSA-fc5q-39xc-vjpf picomatch (high)')
})

Then(/^終了コードが (\d+) になり、moderate の脆弱性があるパッケージの件数が表示される$/, function (this: World, status: string) {
  assertExit(this, status)
  assertOutputIncludes(this, 'moderate 1', 'high 0')
})

Then(/^終了コードが (\d+) になり、警告に、high 以上の脆弱性のあるパッケージの件数として 1 件と表示される$/, function (this: World, status: string) {
  assertExit(this, status)
  assertOutputIncludes(this, 'WARNING: 配布ツリー: high 以上の脆弱なパッケージ 1 件')
})

Then('警告に、high 以上の脆弱性のあるパッケージの件数として 1 件と表示される', function (this: World) {
  assertOutputIncludes(this, 'WARNING: 配布ツリー: high 以上の脆弱なパッケージ 1 件')
})

Then(/^終了コードが (\d+) になり、「([^」]+)」と表示される$/, function (this: World, status: string, text: string) {
  assertExit(this, status)
  assertOutputIncludes(this, text)
})
