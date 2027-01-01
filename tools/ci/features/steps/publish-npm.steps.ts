/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'

import { useAdvisoryRegistry } from './mcp-audit.steps.ts'
import { failureLog, assetPath, createRepository, ensurePublishRepository, git, isRecord, PLUGINS, readJson, REPO_ROOT, resultOf, runShell, stateOf, writeJson } from './mcp-release-repository.ts'
import { createRun, expand, finishRun, runWorkflowJob, setEvent } from './workflow-run.ts'
import type { JobResult, Step, Values, WorkflowRun } from './workflow-run.ts'
import { workflowJob } from './world.ts'
import type { CiWorld } from './world.ts'

const WORKFLOW = 'publish-npm.yml'
const CONTAINER_ROOT = '/workspaces/base/pecot'
const ENVIRONMENT = 'npm-publish'
// 正式版と開発版を公開する job
const JOBS = ['publish', 'publish-dev']
const PACKAGES = ['@pecot/visual-mcp', '@pecot/tools-mcp', '@pecot/workflow-mcp']
const NEXT_BEFORE = '1.2.3-dev.40'
const RELEASED = '1.2.3'
const RUN_NUMBER = 57
const PLUGIN = '(pecot-tools|pecot-workflow|pecot-visual)'

interface RunState extends WorkflowRun {
  // 実行の前の npm の dist-tag
  tagsBefore: string
}

const runs = new WeakMap<World, RunState>()

function runOf(world: World): RunState {
  const existing = runs.get(world)
  if (existing !== undefined) return existing
  const created: RunState = { ...createRun(), tagsBefore: '' }
  runs.set(world, created)
  return created
}

function packageOf(plugin: string): string {
  return `@pecot/${plugin.replace('pecot-', '')}-mcp`
}

// 次の patch のバージョンの開発版
function developmentVersion(version: string, runNumber: number): string {
  const [major = '', minor = '', patch = ''] = version.split('.', 3)
  return `${major}.${minor}.${String(Number(patch) + 1)}-dev.${String(runNumber)}`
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

function artifactDirectory(world: World, name: string): string {
  return path.join(stateOf(world).root, 'artifacts', name)
}

// `uses` の step のうち、npm パッケージを受け渡す step だけを、結果が同じ処理に置き換える
async function runAction(world: World, step: Step, cwd: string, values: Values, environment: Readonly<Record<string, string>>): Promise<number> {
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

async function runJob(world: World, name: string, cwd: string, matrix: Readonly<Record<string, string>> = {}): Promise<JobResult> {
  return runWorkflowJob(world, runOf(world), { workflow: WORKFLOW, name, cwd, matrix, runAction: async (...step) => runAction(world, ...step) })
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
    for (const file of ['tools/ci/bin/dev-superseded.mjs', 'tools/ci/bin/dev-version.mjs', `plugins/${matrix.plugin}/.claude-plugin/plugin.json`]) {
      mkdirSync(path.dirname(path.join(checkout, file)), { recursive: true })
      cpSync(path.join(repository, file), path.join(checkout, file))
    }
    await runJob(world, 'publish-dev', checkout, matrix)
  }
}

function setContext(world: World, event: Readonly<Record<string, unknown>>): void {
  const run = runOf(world)
  setEvent(run, event)
  run.tagsBefore = JSON.stringify(PACKAGES.map(name => registryEntry(world, name).tags))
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

// main への push で起動した、開発版を公開する
async function publishDevelopment(world: CiWorld): Promise<void> {
  setContext(world, { event_name: 'push', ref: 'refs/heads/main', run_number: RUN_NUMBER })
  await runDevelopmentJobs(world)
  finishRun(world, runOf(world))
}

Given('開発者が、main 以外のブランチで作業している', function (this: World) {
  createRepository(this, PLUGINS)
  git(this, 'switch', '--quiet', '--create', 'feature')
})

Given(/^pecot-tools の `next` が、(\d+) 回目の実行の開発版になっている$/, function (this: World, runNumber: string) {
  createRepository(this, ['pecot-tools'], { 'pecot-tools': RELEASED })
  const next = developmentVersion(RELEASED, Number(runNumber))
  setRegistryEntry(this, packageOf('pecot-tools'), [RELEASED, next], { latest: RELEASED, next })
})

Given(/^npm に、(\d+) 回目の実行の開発版が公開されていない$/, function (this: World, runNumber: string) {
  const version = developmentVersion(RELEASED, Number(runNumber))
  const name = packageOf('pecot-tools')
  assert.ok(!registryEntry(this, name).versions.includes(version))
  createTarball(this, name, version, path.join(stateOf(this).root, 'artifacts/tools-mcp-dev'))
})

Given(/^pecot-tools 1\.2\.3 の Release に、([\d.]+) の npm パッケージが添付されている$/, function (this: World, version: string) {
  createTarball(this, packageOf('pecot-tools'), version, path.dirname(assetPath(this, 'x')))
})

// eslint-disable-next-line security/detect-non-literal-regexp -- 引数は、このファイルの定数
Given(new RegExp(String.raw`^npm に、${PLUGIN} ([\d.]+) が公開されていない$`), function (this: World, plugin: string, version: string) {
  assert.ok(!registryEntry(this, packageOf(plugin)).versions.includes(version))
})

// eslint-disable-next-line security/detect-non-literal-regexp -- 引数は、このファイルの定数
Given(new RegExp(String.raw`^npm に、${PLUGIN} ([\d.]+) が公開されている$`), function (this: World, plugin: string, version: string) {
  setRegistryEntry(this, packageOf(plugin), [version], { latest: version })
})

Given('リポジトリが、非公開になっている', function (this: World) {
  runOf(this).context.set('github.event.repository.private', 'true')
})

When('開発者が、pecot-tools だけの変更を main に追加する', async function (this: CiWorld) {
  ensurePublishRepository(this, 'pecot-tools')
  setRegistryEntry(this, packageOf('pecot-tools'), [RELEASED, NEXT_BEFORE], { latest: RELEASED, next: NEXT_BEFORE })
  commitChange(this, 'plugins/pecot-tools/cli/docs/mcp-dist-README.md')
  await publishDevelopment(this)
})

When('開発者が、3 つのプラグインに共通の依存の変更を main に追加する', async function (this: CiWorld) {
  createRepository(this, PLUGINS)
  writeFileSync(path.join(stateOf(this).repository, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n')
  commitChange(this, 'pnpm-lock.yaml')
  await publishDevelopment(this)
})

When('開発者が、そのブランチで開発版の公開を開始する', async function (this: CiWorld) {
  setContext(this, { event_name: 'workflow_dispatch', ref: 'refs/heads/feature', run_number: RUN_NUMBER, inputs: { 'tag': '', 'dry-run': false } })
  await runDevelopmentJobs(this)
  finishRun(this, runOf(this))
})

When(/^開発者が、(\d+) 回目の実行を再実行する$/, async function (this: CiWorld, runNumber: string) {
  setContext(this, { event_name: 'push', ref: 'refs/heads/main', run_number: Number(runNumber) })
  await runJob(this, 'publish-dev', stateOf(this).repository, { plugin: 'pecot-tools', name: 'tools' })
  finishRun(this, runOf(this))
})

When(/^(?:GitHub |開発者)が、(pecot-tools|pecot-workflow|pecot-visual) ([\d.]+) の npm への公開を(?:もう一度)?開始する$/, async function (this: CiWorld, plugin: string, version: string) {
  const tag = `${plugin}-v${version}`
  setContext(this, { event_name: 'workflow_dispatch', ref: `refs/tags/${tag}`, inputs: { tag } })
  const cwd = path.join(stateOf(this).root, 'publish')
  mkdirSync(cwd)
  await runJob(this, 'publish', cwd)
  finishRun(this, runOf(this))
})

// eslint-disable-next-line security/detect-non-literal-regexp -- 引数は、このファイルの定数
Then(new RegExp(String.raw`^([\d.]+) の次のバージョンの開発版として、${PLUGIN} が npm に公開される$`), function (this: CiWorld, released: string, plugin: string) {
  assert.equal(resultOf(this).status, 0, failureLog(resultOf(this).output))
  const version = developmentVersion(released, RUN_NUMBER)
  const entry = registryEntry(this, packageOf(plugin))
  assert.ok(entry.versions.includes(version), JSON.stringify(entry))
  assert.equal(entry.tags['next'], version)
})

Then('pecot-tools の `latest` が変わらない', function (this: World) {
  assert.equal(registryEntry(this, packageOf('pecot-tools')).tags['latest'], RELEASED)
})

Then('pecot-visual と pecot-workflow は公開されない', function (this: World) {
  for (const plugin of ['pecot-visual', 'pecot-workflow']) assert.deepEqual(registryEntry(this, packageOf(plugin)).versions, [])
  assert.equal(publishCalls(this).length, 1)
})

Then('pecot-visual・pecot-tools・pecot-workflow の開発版が、npm に公開される', function (this: CiWorld) {
  assert.equal(resultOf(this).status, 0, failureLog(resultOf(this).output))
  for (const plugin of PLUGINS) {
    const released = String(readJson(path.join(REPO_ROOT, 'plugins', plugin, '.claude-plugin/plugin.json'))['version'])
    const version = developmentVersion(released, RUN_NUMBER)
    assert.deepEqual(registryEntry(this, packageOf(plugin)), { versions: [version], tags: { next: version } })
  }
})

Then('開発版の公開は main からだけ開始できることが表示される', function (this: CiWorld) {
  assert.ok(resultOf(this).output.includes('開発版の本番の publish は main からだけ起動できます'), resultOf(this).output)
})

Then('どの npm パッケージも公開されない', function (this: World) {
  assert.deepEqual(publishCalls(this), [])
})

Then('`next` がより新しい開発版であることが表示される', function (this: CiWorld) {
  assert.ok(resultOf(this).output.includes('next がこの run より新しい開発版を指しています'), resultOf(this).output)
})

Then('pecot-tools の `next` が変わらない', function (this: World) {
  assert.equal(JSON.stringify(PACKAGES.map(name => registryEntry(this, name).tags)), runOf(this).tagsBefore)
  assert.deepEqual(publishCalls(this), [])
})

// eslint-disable-next-line security/detect-non-literal-regexp -- 引数は、このファイルの定数
Then(new RegExp(String.raw`^npm に、${PLUGIN} ([\d.]+) が正式版として公開される$`), function (this: CiWorld, plugin: string, version: string) {
  assert.equal(resultOf(this).status, 0, failureLog(resultOf(this).output))
  assert.deepEqual(registryEntry(this, packageOf(plugin)), { versions: [version], tags: { latest: version } })
})

// npm は、OIDC で認証した公開に、公開元の証明を自動で記録する
Then('npm への公開の処理に、公開元の証明を npm に記録する権限がある', function (this: World) {
  for (const name of JOBS) {
    const job = workflowJob(WORKFLOW, name)
    assert.ok(isRecord(job['permissions']) && job['permissions']['id-token'] === 'write', name)
  }
  assert.ok(publishCalls(this).every(call => !call.includes('--provenance') && !call.includes('token')))
})

// Environment `npm-publish` は、GitHub が main とリリースのタグの実行だけに許可する
Then('npm への公開の処理が、main とリリースのタグだけに許可された環境で実行される', function (this: World) {
  assert.deepEqual(JOBS.map(name => workflowJob(WORKFLOW, name)['environment']), [ENVIRONMENT, ENVIRONMENT])
})

Then('npm パッケージとリリースのバージョンの不一致が表示される', function (this: CiWorld) {
  assert.ok(resultOf(this).output.includes('tgz の package.json の name か version が、tag から決めた値と違います'), resultOf(this).output)
})

// eslint-disable-next-line security/detect-non-literal-regexp -- 引数は、このファイルの定数
Then(new RegExp(String.raw`^npm に、${PLUGIN} ([\d.]+) が公開されない$`), function (this: World, plugin: string, version: string) {
  assert.ok(!registryEntry(this, packageOf(plugin)).versions.includes(version))
  assert.deepEqual(publishCalls(this), [])
})

Then('公開済みのバージョンであることが表示される', function (this: CiWorld) {
  assert.ok(resultOf(this).output.includes('公開済みの版です'), resultOf(this).output)
})

// eslint-disable-next-line security/detect-non-literal-regexp -- 引数は、このファイルの定数
Then(new RegExp(String.raw`^npm の ${PLUGIN} ([\d.]+) が変わらない$`), function (this: World, plugin: string, version: string) {
  assert.deepEqual(registryEntry(this, packageOf(plugin)), { versions: [version], tags: { latest: version } })
  assert.deepEqual(publishCalls(this), [])
})
