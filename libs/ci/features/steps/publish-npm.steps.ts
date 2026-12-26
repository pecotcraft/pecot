/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'
import { parse } from 'yaml'

import { useAdvisoryRegistry } from './mcp-audit.steps.ts'
import { failureLog, assetPath, createRepository, git, isRecord, PLUGINS, readJson, REPO_ROOT, resultOf, runShell, stateOf, writeJson } from './mcp-release-repository.ts'

const WORKFLOW = path.join(REPO_ROOT, '.github/workflows/publish-npm.yml')
const CONTAINER_ROOT = '/workspaces/base/pecot'
const ENVIRONMENT = 'npm-publish'
const PACKAGES = ['@pecot/visual-mcp', '@pecot/tools-mcp', '@pecot/workflow-mcp']
const NEXT_BEFORE = '1.2.3-dev.40'

type Values = ReadonlyMap<string, string>

interface JobResult {
  readonly status: 'success' | 'failure'
  readonly outputs: Values
}

interface RunState {
  // GitHub が式に渡す値。キーは `github.ref`・`inputs.tag` などの式
  context: Map<string, string>
  // 実行の前の npm の dist-tag
  tagsBefore: string
  output: string[]
  failed: string[]
}

const runs = new WeakMap<World, RunState>()

function runOf(world: World): RunState {
  const existing = runs.get(world)
  if (existing !== undefined) return existing
  const created: RunState = { context: new Map([['github.repository', 'pecotcraft/pecot'], ['github.event.repository.private', 'false'], ['github.token', 'token']]), tagsBefore: '', output: [], failed: [] }
  runs.set(world, created)
  return created
}

function registryPath(world: World): string {
  return path.join(stateOf(world).npmDirectory, 'registry.json')
}

function registryEntry(world: World, name: string): { versions: readonly string[], tags: Readonly<Record<string, unknown>> } {
  const registry = readJson(registryPath(world))
  const entry = new Map(Object.entries(registry)).get(name)
  if (!isRecord(entry)) return { versions: [], tags: {} }
  const versions = Array.isArray(entry['versions']) ? entry['versions'].map(String) : []
  return { versions, tags: isRecord(entry['tags']) ? entry['tags'] : {} }
}

function setRegistryEntry(world: World, name: string, versions: readonly string[], tags: Readonly<Record<string, string>>): void {
  writeJson(registryPath(world), { ...readJson(registryPath(world)), [name]: { versions, tags } })
}

function publishCalls(world: World): readonly string[] {
  return readFileSync(path.join(stateOf(world).npmDirectory, 'calls.log'), 'utf8').split('\n').filter(line => line !== '')
}

function jobOf(name: string): Readonly<Record<string, unknown>> {
  const workflow: unknown = parse(readFileSync(WORKFLOW, 'utf8'))
  assert.ok(isRecord(workflow) && isRecord(workflow['jobs']))
  const job = new Map(Object.entries(workflow['jobs'])).get(name)
  assert.ok(isRecord(job), name)
  return job
}

// `${{ 式 }}` を、式の値に置き換える。値の無い式は、GitHub と同じく空の文字列にする
function expand(text: string, values: Values): string {
  return text.replaceAll(/\$\{\{([^}]+)\}\}/g, (_, expression: string) => values.get(expression.trim()) ?? '')
}

// step の `if` のうち、publish-npm.yml が使用する形だけを判定する
function isEnabled(condition: unknown, values: Values): boolean {
  if (condition === undefined) return true
  assert.ok(typeof condition === 'string')
  const expression = condition.replace(/^\$\{\{\s*/, '').replace(/\s*\}\}$/, '')
  const compared = /^(\S+) == '([^']*)'$/.exec(expression)
  if (compared !== null) return (values.get(compared[1] ?? '') ?? '') === compared[2]
  if (/^[\w.-]+$/.test(expression)) return values.get(expression) === 'true'
  throw new Error(`判定できない if: ${expression}`)
}

function environmentOf(source: unknown, values: Values): Record<string, string> {
  return isRecord(source) ? Object.fromEntries(Object.entries(source).map(([name, value]) => [name, expand(String(value), values)])) : {}
}

function readAssignments(file: string): Record<string, string> {
  if (!existsSync(file)) return {}
  const lines = readFileSync(file, 'utf8').split('\n').filter(line => line.includes('='))
  return Object.fromEntries(lines.map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]))
}

function artifactDirectory(world: World, name: string): string {
  return path.join(stateOf(world).root, 'artifacts', name)
}

async function runScript(world: World, script: string, cwd: string, environment: Readonly<Record<string, string>>): Promise<number> {
  const done = await runShell(world, script, cwd, environment, ['-e'])
  runOf(world).output.push(done.output)
  return done.status
}

// `uses` の step のうち、npm パッケージを受け渡す step だけを、結果が同じ処理に置き換える
async function runAction(world: World, step: Readonly<Record<string, unknown>>, cwd: string, values: Values, environment: Readonly<Record<string, string>>): Promise<number> {
  const inputs = isRecord(step['with']) ? step['with'] : {}
  if (step['name'] === 'Build dev package') {
    const command = String(inputs['runCmd']).split(CONTAINER_ROOT).join(cwd)
    const built = await runShell(world, command, cwd, { ...environment, PECOT_AUDIT_REGISTRY: await useAdvisoryRegistry(world) })
    runOf(world).output.push(built.output)
    return built.status
  }
  if (step['name'] === 'Upload package') {
    const directory = path.join(cwd, '.pecot/tmp/dev-publish')
    const files = readdirSync(directory).filter(file => file.endsWith('.tgz'))
    if (files.length === 0) return 1
    const artifact = artifactDirectory(world, expand(String(inputs['name']), values))
    mkdirSync(artifact, { recursive: true })
    for (const file of files) cpSync(path.join(directory, file), path.join(artifact, file))
    return 0
  }
  if (step['name'] === 'Download package') {
    const artifact = artifactDirectory(world, expand(String(inputs['name']), values))
    if (!existsSync(artifact)) return 1
    cpSync(artifact, cwd, { recursive: true })
    return 0
  }
  return 0
}

// job の step を、ワークフローと同じ順に、同じ環境変数で実行する
async function runJob(world: World, name: string, cwd: string, matrix: Readonly<Record<string, string>> = {}): Promise<JobResult> {
  const job = jobOf(name)
  const run = runOf(world)
  const values = new Map([...run.context, ...Object.entries(matrix).map(([key, value]): [string, string] => [`matrix.${key}`, value])])
  const files = path.join(stateOf(world).root, `job-${name}-${String(Date.now())}`)
  mkdirSync(files, { recursive: true })
  const jobEnvironment = { ...environmentOf(job['env'], values), GITHUB_ENV: path.join(files, 'env'), RUNNER_TEMP: files }
  const steps = Array.isArray(job['steps']) ? job['steps'] : []
  for (const [index, step] of steps.entries()) {
    assert.ok(isRecord(step))
    if (!isEnabled(step['if'], values)) continue
    const outputFile = path.join(files, `output-${String(index)}`)
    const environment = { ...jobEnvironment, ...readAssignments(jobEnvironment.GITHUB_ENV), ...environmentOf(step['env'], values), GITHUB_OUTPUT: outputFile }
    const status = typeof step['run'] === 'string' ? await runScript(world, step['run'], cwd, environment) : await runAction(world, step, cwd, values, environment)
    if (typeof step['id'] === 'string') {
      const assigned = Object.entries(readAssignments(outputFile))
      for (const [key, value] of assigned) values.set(`steps.${step['id']}.outputs.${key}`, value)
    }
    if (status !== 0) {
      run.failed.push(`${name}: ${String(step['name'])}`)
      return { status: 'failure', outputs: values }
    }
  }
  return { status: 'success', outputs: values }
}

// 開発版の 3 つの job を、matrix のプラグインごとに実行する。publish-dev は、build-dev が失敗したプラグインでも実行される
async function runDevelopmentJobs(world: World): Promise<void> {
  const { repository } = stateOf(world)
  const targets = await runJob(world, 'dev-targets', repository)
  assert.equal(targets.status, 'success', runOf(world).output.join('\n'))
  const plugins: unknown = JSON.parse(targets.outputs.get('steps.targets.outputs.plugins') ?? '[]')
  assert.ok(Array.isArray(plugins))
  for (const entry of plugins) {
    assert.ok(isRecord(entry))
    const matrix = { plugin: String(entry['plugin']), name: String(entry['name']) }
    // GitHub では、プラグインごとに別の runner で実行される
    rmSync(path.join(repository, '.pecot/tmp/dev-publish'), { recursive: true, force: true })
    await runJob(world, 'build-dev', repository, matrix)
    if (runOf(world).context.get('inputs.dry-run') === 'true') continue
    const checkout = path.join(stateOf(world).root, `publish-dev-${matrix.name}`)
    for (const file of ['libs/ci/bin/dev-superseded.mjs', 'libs/ci/bin/dev-version.mjs', `plugins/${matrix.plugin}/.claude-plugin/plugin.json`]) {
      mkdirSync(path.dirname(path.join(checkout, file)), { recursive: true })
      cpSync(path.join(repository, file), path.join(checkout, file))
    }
    await runJob(world, 'publish-dev', checkout, matrix)
  }
}

function setContext(world: World, input: string): void {
  const run = runOf(world)
  const event: unknown = JSON.parse(input)
  assert.ok(isRecord(event))
  for (const [key, value] of Object.entries(event)) {
    if (!isRecord(value)) run.context.set(`github.${key}`, String(value))
  }
  const inputs = isRecord(event['inputs']) ? event['inputs'] : {}
  for (const [key, value] of Object.entries(inputs)) run.context.set(`inputs.${key}`, String(value))
  run.tagsBefore = JSON.stringify(PACKAGES.map(name => registryEntry(world, name).tags))
}

function finish(world: World): void {
  const run = runOf(world)
  const result = { status: run.failed.length === 0 ? 0 : 1, output: run.output.join('\n') }
  stateOf(world).result = result
  world.attach(`${result.output}\n失敗した step: ${run.failed.join(', ')}`, 'text/plain')
}

// バージョンと名前だけを持つ npm パッケージを作成する
function createTarball(world: World, name: string, version: string, directory: string): void {
  const source = path.join(stateOf(world).root, `tarball-${version}`)
  writeJson(path.join(source, 'package/package.json'), { name, version })
  mkdirSync(directory, { recursive: true })
  execFileSync('tar', ['-czf', path.join(directory, `${name.replace('@pecot/', 'pecot-')}-${version}.tgz`), '-C', source, 'package'])
}

function commitChange(world: World, file: string): void {
  const run = runOf(world)
  run.context.set('github.event.before', git(world, 'rev-parse', 'HEAD').trim())
  appendFileSync(path.join(stateOf(world).repository, file), '\n')
  git(world, 'add', '--force', file)
  git(world, 'commit', '--quiet', '--message', `${file} を変更`)
  run.context.set('github.sha', git(world, 'rev-parse', 'HEAD').trim())
}

Given('main に、pecot-tools のファイルだけを変更した commit が push された', function (this: World) {
  setRegistryEntry(this, '@pecot/tools-mcp', ['1.2.3', NEXT_BEFORE], { latest: '1.2.3', next: NEXT_BEFORE })
  commitChange(this, 'plugins/pecot-tools/cli/docs/mcp-dist-README.md')
})

Given(/^main に、`pnpm-lock\.yaml` だけを変更した commit が push された$/, function (this: World) {
  createRepository(this, PLUGINS)
  writeFileSync(path.join(stateOf(this).repository, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n')
  commitChange(this, 'pnpm-lock.yaml')
})

Given('開発者が、main 以外のブランチで作業している', function (this: World) {
  createRepository(this, PLUGINS)
  git(this, 'switch', '--quiet', '--create', 'feature')
})

Given(/^`@pecot\/tools-mcp` の dist-tag `next` が、実行の番号 (\d+) の開発版を指定している$/, function (this: World, runNumber: string) {
  createRepository(this, ['pecot-tools'], { 'pecot-tools': '1.2.3' })
  const next = `1.2.4-dev.${runNumber}`
  setRegistryEntry(this, '@pecot/tools-mcp', ['1.2.3', next], { latest: '1.2.3', next })
})

Given(/^実行の番号 (\d+) の開発版は、npm に公開されていない$/, function (this: World, runNumber: string) {
  const version = `1.2.4-dev.${runNumber}`
  assert.ok(!registryEntry(this, '@pecot/tools-mcp').versions.includes(version))
  createTarball(this, '@pecot/tools-mcp', version, path.join(stateOf(this).root, 'artifacts/tools-mcp-dev'))
})

Given(/^タグ `([^`]+)` の Release に、バージョンが ([\d.]+) の `([^`]+)` の npm パッケージが添付されている$/, function (this: World, _tag: string, version: string, name: string) {
  createTarball(this, name, version, path.dirname(assetPath(this, 'x')))
})

Given(/^npm に、`([^`]+)` の ([\d.]+) が公開されていない$/, function (this: World, name: string, version: string) {
  assert.ok(!registryEntry(this, name).versions.includes(version))
})

Given(/^npm に、`([^`]+)` の ([\d.]+) が公開されている$/, function (this: World, name: string, version: string) {
  setRegistryEntry(this, name, [version], { latest: version })
})

Given('リポジトリが private になっている', function (this: World) {
  runOf(this).context.set('github.event.repository.private', 'true')
})

When(/^GitHub が、main への push で `publish-npm\.yml` を起動する$/, async function (this: World, input: string) {
  setContext(this, input)
  await runDevelopmentJobs(this)
  finish(this)
})

When(/^開発者が、`tag` と `dry-run` を指定せずに、そのブランチで `publish-npm\.yml` を起動する$/, async function (this: World, input: string) {
  setContext(this, input)
  await runDevelopmentJobs(this)
  finish(this)
})

When(/^開発者が、実行の番号 \d+ の `publish-npm\.yml` の実行を再実行する$/, async function (this: World, input: string) {
  setContext(this, input)
  await runJob(this, 'publish-dev', stateOf(this).repository, { plugin: 'pecot-tools', name: 'tools' })
  finish(this)
})

When(/^(?:リリースの処理|開発者)が、`tag` に `[^`]+` を指定して `publish-npm\.yml` を(?:もう一度)?起動する$/, async function (this: World, input: string) {
  setContext(this, input)
  const cwd = path.join(stateOf(this).root, 'publish')
  mkdirSync(cwd)
  await runJob(this, 'publish', cwd)
  finish(this)
})

Then(/^`([^`]+)` の `([^`]+)` が、dist-tag `next` で公開される$/, function (this: World, name: string, version: string) {
  assert.equal(resultOf(this).status, 0, failureLog(resultOf(this).output))
  const entry = registryEntry(this, name)
  assert.ok(entry.versions.includes(version), JSON.stringify(entry))
  assert.equal(entry.tags['next'], version)
})

Then(/^`@pecot\/tools-mcp` の dist-tag `latest` が変わらない$/, function (this: World) {
  assert.equal(registryEntry(this, '@pecot/tools-mcp').tags['latest'], '1.2.3')
})

Then(/^`@pecot\/visual-mcp` と `@pecot\/workflow-mcp` は公開されない$/, function (this: World) {
  for (const name of ['@pecot/visual-mcp', '@pecot/workflow-mcp']) assert.deepEqual(registryEntry(this, name).versions, [])
  assert.equal(publishCalls(this).length, 1)
})

Then(/^`@pecot\/visual-mcp`・`@pecot\/tools-mcp`・`@pecot\/workflow-mcp` の開発版が、dist-tag `next` で公開される$/, function (this: World) {
  assert.equal(resultOf(this).status, 0, failureLog(resultOf(this).output))
  for (const plugin of PLUGINS) {
    const version = String(readJson(path.join(REPO_ROOT, 'plugins', plugin, '.claude-plugin/plugin.json'))['version'])
    const [major, minor, patch] = version.split('.', 3)
    const entry = registryEntry(this, `@pecot/${plugin.replace('pecot-', '')}-mcp`)
    assert.deepEqual(entry, { versions: [`${String(major)}.${String(minor)}.${String(Number(patch) + 1)}-dev.57`], tags: { next: entry.versions[0] } })
  }
})

Then('失敗として終了し、開発版の公開は main からだけ起動できることが表示される', function (this: World) {
  assert.equal(resultOf(this).status, 1)
  assert.ok(resultOf(this).output.includes('開発版の本番の publish は main からだけ起動できます'), resultOf(this).output)
})

Then('どの npm パッケージも公開されない', function (this: World) {
  assert.deepEqual(publishCalls(this), [])
})

Then(/^`next` が、より新しい開発版を指定していることが表示され、正常終了する$/, function (this: World) {
  assert.equal(resultOf(this).status, 0, failureLog(resultOf(this).output))
  assert.ok(resultOf(this).output.includes('next がこの run より新しい開発版を指しています'), resultOf(this).output)
})

Then(/^`@pecot\/tools-mcp` の dist-tag `next` が変わらない$/, function (this: World) {
  assert.equal(JSON.stringify(PACKAGES.map(name => registryEntry(this, name).tags)), runOf(this).tagsBefore)
  assert.deepEqual(publishCalls(this), [])
})

Then(/^npm に、`([^`]+)` の ([\d.]+) が、dist-tag `latest` で公開される$/, function (this: World, name: string, version: string) {
  assert.equal(resultOf(this).status, 0, failureLog(resultOf(this).output))
  assert.deepEqual(registryEntry(this, name), { versions: [version], tags: { latest: version } })
})

// npm は、OIDC で認証した公開に、公開元の証明を自動で記録する。Environment は、GitHub が main とリリースのタグの実行だけに許可する
Then(/^公開の job が、公開元の証明（provenance）を記録する OIDC の権限と、Environment `npm-publish` を指定している$/, function (this: World) {
  for (const name of ['publish', 'publish-dev']) {
    const job = jobOf(name)
    assert.equal(job['environment'], ENVIRONMENT, name)
    assert.ok(isRecord(job['permissions']) && job['permissions']['id-token'] === 'write', name)
  }
  assert.ok(publishCalls(this).every(call => !call.includes('--provenance') && !call.includes('token')))
})

Then(/^失敗として終了し、npm に `([^`]+)` の ([\d.]+) が公開されない$/, function (this: World, name: string, version: string) {
  assert.equal(resultOf(this).status, 1, resultOf(this).output)
  assert.ok(!registryEntry(this, name).versions.includes(version))
})

Then('失敗として終了し、npm パッケージのバージョンがタグと異なることが表示される', function (this: World) {
  assert.equal(resultOf(this).status, 1, resultOf(this).output)
  assert.ok(resultOf(this).output.includes('tgz の package.json の name か version が、tag から決めた値と違います'), resultOf(this).output)
})

Then(/^npm に、`([^`]+)` の ([\d.]+) が公開されない$/, function (this: World, name: string, version: string) {
  assert.ok(!registryEntry(this, name).versions.includes(version))
  assert.deepEqual(publishCalls(this), [])
})

Then('公開済みのバージョンであることが表示され、正常終了する', function (this: World) {
  assert.equal(resultOf(this).status, 0, failureLog(resultOf(this).output))
  assert.ok(resultOf(this).output.includes('公開済みの版です'), resultOf(this).output)
})

Then(/^npm の `([^`]+)` の ([\d.]+) が変更されない$/, function (this: World, name: string, version: string) {
  assert.deepEqual(registryEntry(this, name), { versions: [version], tags: { latest: version } })
  assert.deepEqual(publishCalls(this), [])
})
