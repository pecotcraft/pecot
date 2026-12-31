/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリとリポの中 */
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, readFileSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

import { Given, Then, When } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { literal, PEELED, record, REPOSITORY, respondGit, workflowJob, workflowStep, writeFile } from './world.ts'

const BASE = 'a'.repeat(40)
const FAILED = 'c'.repeat(40)
const HEAD = 'b'.repeat(40)
const CUCUMBER = path.join(REPOSITORY, 'node_modules/@cucumber/cucumber/bin/cucumber.js')
const PROJECT_FILES = ['libs/ci/project.json', 'libs/nx-release/project.json', 'plugins/pecot-tools/project.json', 'plugins/pecot-workflow/project.json']
const PROJECT_PATTERNS = '.claude/skills/project.json .githooks/project.json libs/*/project.json plugins/*/project.json'
// 呼び出し元の CI の job の変数で、結果が変わらないようにする
const JOB_VARIABLES = ['NX_BASE', 'NX_HEAD', 'NO_PREV', 'PECOT_NX_LANE', 'PECOT_NX_CI', 'PECOT_CI_NX_CACHE', 'NX_SKIP_NX_CACHE', 'NX_SELF_HOSTED_REMOTE_CACHE_SERVER', 'NX_SELF_HOSTED_REMOTE_CACHE_ACCESS_TOKEN']

interface Workspace {
  readonly repository: string
  readonly executed: string
}

function workspace(world: CiWorld): Workspace {
  return { repository: path.join(world.directory, 'workspace'), executed: path.join(world.directory, 'executed.log') }
}

function commandTarget(command: string, inputs: readonly unknown[], cwd: string): Record<string, unknown> {
  return { executor: 'nx:run-commands', inputs, options: { command, cwd } }
}

function pickles(directory: string): Record<string, string> {
  return { runtime: `node libs/scenario-runs/bin/system-pickles.mjs hash ${directory}` }
}

function feature(scenarios: Readonly<Record<string, string>>): string {
  const lines = Object.entries(scenarios).flatMap(([name, tag]) => [`  ${tag}`, `  Scenario: ${name}`, '    Given 前提がある', '    When 操作する', '    Then 結果になる', ''])
  return ['Feature: 試しの機能', '', ...lines].join('\n')
}

// ci の cucumber.mjs の設定のうち、.feature と step 定義と出力だけを、試しのものに替える
function writeCucumber(world: CiWorld, directory: string): void {
  const { executed } = workspace(world)
  const shared = pathToFileURL(path.join(REPOSITORY, 'libs/ci/features/cucumber.mjs')).href
  writeFile(path.join(directory, 'cucumber.mjs'), [
    `import shared from ${JSON.stringify(shared)}`,
    'const { formatOptions, ...config } = shared',
    `export default { ...config, import: [${JSON.stringify(path.join(directory, 'steps.mjs'))}], paths: [${JSON.stringify(path.join(directory, '*.feature'))}], format: ['progress'] }`,
    '',
  ].join('\n'))
  writeFile(path.join(directory, 'steps.mjs'), [
    'import { appendFileSync } from \'node:fs\'',
    'import { After, Given, Then, When } from \'@cucumber/cucumber\'',
    String.raw`After(({ pickle }) => appendFileSync(${JSON.stringify(executed)}, pickle.name + '\n'))`,
    'Given(\'前提がある\', () => {})',
    'When(\'操作する\', () => {})',
    'Then(\'結果になる\', () => {})',
    '',
  ].join('\n'))
}

// このリポの nx.json と、テストスイートを持つ project を、一時ディレクトリに作成する
function createWorkspace(world: CiWorld): string {
  for (const name of JOB_VARIABLES) Reflect.deleteProperty(process.env, name)
  const { repository } = workspace(world)
  if (existsSync(repository)) return repository
  writeFile(path.join(repository, 'package.json'), '{"name": "levels-fixture", "private": true}\n')
  copyFileSync(path.join(REPOSITORY, 'nx.json'), path.join(repository, 'nx.json'))
  copyFileSync(path.join(REPOSITORY, '.nxignore'), path.join(repository, '.nxignore'))
  writeFile(path.join(repository, '.gitignore'), 'node_modules/\n.nx/\n.pecot/\n')
  symlinkSync(path.join(REPOSITORY, 'node_modules'), path.join(repository, 'node_modules'))
  const project = (file: string, name: string, targets: Readonly<Record<string, unknown>>): void => {
    writeFile(path.join(repository, file), JSON.stringify({ name, targets }))
  }
  const cucumber = `node ${CUCUMBER} --config features/cucumber.mjs`
  const outside = 'node libs/scenario-runs/bin/test-features.mjs --project'
  project('libs/ci/project.json', 'ci', { 'test-features': commandTarget(`${cucumber} --tags 'not @github'`, ['{projectRoot}/bin/**/*', '{projectRoot}/features/**/*'], 'libs/ci') })
  project('libs/nx-release/project.json', 'nx-release', {
    'test-lib': commandTarget('echo test-lib', ['{projectRoot}/src/**/*'], 'libs/nx-release'),
    'test-features': commandTarget(cucumber, ['{projectRoot}/src/**/*', '{projectRoot}/features/**/*'], 'libs/nx-release'),
  })
  project('plugins/pecot-tools/project.json', 'pecot-tools', { 'test-features-aws': commandTarget(`${outside} pecot-tools`, ['{projectRoot}/cli/src/**/*', pickles('plugins/pecot-tools/features')], '.') })
  project('plugins/pecot-workflow/project.json', 'pecot-workflow', { 'test-features-github': commandTarget(`${outside} pecot-workflow`, ['{projectRoot}/cli/src/**/*', pickles('plugins/pecot-workflow/features')], '.') })
  const both = feature({ システムテストのシナリオ: '@system', システム統合テストのシナリオ: '@system-integration' })
  writeFile(path.join(repository, 'libs/ci/features/sample.feature'), both)
  writeFile(path.join(repository, 'libs/nx-release/features/sample.feature'), both)
  writeFile(path.join(repository, 'plugins/pecot-tools/features/sample.feature'), both)
  writeFile(path.join(repository, 'plugins/pecot-workflow/features/sample.feature'), both)
  writeCucumber(world, path.join(repository, 'libs/ci/features'))
  for (const file of ['libs/ci/bin/tool.sh', 'libs/nx-release/src/index.ts', 'plugins/pecot-tools/cli/src/index.ts', 'plugins/pecot-workflow/cli/src/index.ts']) writeFile(path.join(repository, file), 'v1\n')
  Object.assign(world.environment, {
    NX_DAEMON: 'false',
    NX_CACHE_DIRECTORY: path.join(world.directory, 'nx-state/cache'),
    NX_WORKSPACE_DATA_DIRECTORY: path.join(world.directory, 'nx-state/workspace-data'),
    PECOT_VERSION_PLAN_BASE: BASE,
  })
  return repository
}

// base から head までに、指定したファイルが変わったと応答する git のテストダブルを配置する
function changedBetween(world: CiWorld, base: string, head: string, files: readonly string[]): void {
  const repository = createWorkspace(world)
  const lines = files.map(file => `${file}\n`).join('')
  const listed = files.map(file => `${file}\0`).join('')
  const features = files.filter(file => file.endsWith('.feature'))
  respondGit(world, {
    'rev-parse --show-toplevel': [{ stdout: `${repository}\n` }],
    [`rev-parse --verify --quiet ${head}${PEELED}`]: [{ stdout: `${head}\n` }],
    [`rev-parse --verify --quiet ${base}`]: [{ stdout: `${base}\n` }],
    [`merge-base ${base} ${head}`]: [{ stdout: `${base}\n` }],
    [`cat-file -e ${base}`]: [{}],
    [`cat-file -e ${head}`]: [{}],
    [`cat-file -e ${base}${PEELED}`]: [{}],
    [`cat-file -e ${head}${PEELED}`]: [{}],
    [`rev-parse ${base}${PEELED}`]: [{ stdout: `${base}\n` }],
    [`rev-parse ${head}${PEELED}`]: [{ stdout: `${head}\n` }],
    [`-C ${repository} diff --name-only ${base} ${head}`]: [{ stdout: lines }],
    [`diff --name-only --no-renames --relative -z ${base} ${head}`]: [{ stdout: listed }],
    [`ls-files -z -- plugins/*/project.json libs/*/project.json`]: [{ stdout: PROJECT_FILES.map(file => `${file}\0`).join('') }],
    [`ls-files -z -- ${PROJECT_PATTERNS}`]: [{ stdout: PROJECT_FILES.map(file => `${file}\0`).join('') }],
    ...Object.fromEntries(['plugins/pecot-tools/features', 'plugins/pecot-workflow/features'].map(directory => [
      `diff --name-only --no-renames -z ${base} ${head} -- ${directory}`, [{ stdout: features.filter(file => file.startsWith(`${directory}/`)).map(file => `${file}\0`).join('') }],
    ])),
    'remote -v': [{}],
    '--version': [{ stdout: 'git version 2.54.0\n' }],
    'hash-object pnpm-lock.yaml': [{ status: 128 }],
  })
}

// ワークフローの job が指定する、実行するテストレベル
function selection(workflow: string, job: string): Record<string, string> {
  const { env } = workflowJob(workflow, job)
  const value = env === undefined ? undefined : record(env)['PECOT_TEST_LEVELS']
  return typeof value === 'string' ? { PECOT_TEST_LEVELS: value } : {}
}

function runCommand(world: CiWorld, command: string, environment: Readonly<Record<string, string>>): void {
  const [script = '', ...arguments_] = world.fill(command).trim().split(' ')
  world.run('bash', [path.join(REPOSITORY, script), ...arguments_], workspace(world).repository, environment)
}

function executed(world: CiWorld): readonly string[] {
  assert.equal(world.last.status, 0, world.last.stdout + world.last.stderr)
  const { executed: file } = workspace(world)
  return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(line => line !== '') : []
}

function listed(world: CiWorld): readonly unknown[] {
  assert.equal(world.last.status, 0, world.last.stderr)
  const line = world.last.stdout.split('\n').find(entry => entry.startsWith('lanes=')) ?? ''
  const lanes: unknown = JSON.parse(line.slice('lanes='.length))
  assert.ok(Array.isArray(lanes))
  return lanes.map(lane => record(lane)['lane'])
}

for (const step of ['PR が `libs/ci/bin/` のスクリプトを変更している', 'main に追加された commit が、`libs/ci/bin/` のスクリプトを変更している']) {
  Given(literal(step), function (this: CiWorld) {
    changedBetween(this, BASE, HEAD, ['libs/ci/bin/tool.sh'])
  })
}

Given(literal('`ci:test-features` に、システムテストのシナリオと、システム統合テストのシナリオがある'), function (this: CiWorld) {
  const source = readFileSync(path.join(workspace(this).repository, 'libs/ci/features/sample.feature'), 'utf8')
  assert.deepEqual(source.match(/@[\w-]+/g), ['@system', '@system-integration'])
})

Given(literal('PR が、`pecot-workflow:test-features-github` のシステム統合テストのシナリオを 1 つだけ変更している'), function (this: CiWorld) {
  const file = 'plugins/pecot-workflow/features/sample.feature'
  changedBetween(this, BASE, HEAD, [file])
  const before = readFileSync(path.join(workspace(this).repository, file), 'utf8')
  const start = before.indexOf('@system-integration')
  const after = before.slice(0, start) + before.slice(start).replace('結果になる', '変更後の結果になる')
  writeFile(path.join(workspace(this).repository, file), after)
  respondGit(this, { [`show ${BASE}:${file}`]: [{ stdout: before }], [`show ${HEAD}:${file}`]: [{ stdout: after }] })
  this.values.set('BASE', BASE)
})

Given(literal('マージキューに追加された PR が、`libs/nx-release/src/` を変更している'), function (this: CiWorld) {
  changedBetween(this, BASE, HEAD, ['libs/nx-release/src/index.ts'])
  this.values.set('BASE', BASE)
})

Given(literal('`nx-release:test-features` のシナリオが、すべてシステム統合テストになっている'), function (this: CiWorld) {
  writeFile(path.join(workspace(this).repository, 'libs/nx-release/features/sample.feature'), feature({ システム統合テストのシナリオ: '@system-integration' }))
})

// 失敗した実行の commit は、nx-set-shas の base にならない。base は、最後に成功した実行の commit のままになる
Given(literal('`libs/ci/bin/` を変更した commit の、システム統合テストの実行が失敗している'), function (this: CiWorld) {
  changedBetween(this, BASE, FAILED, ['libs/ci/bin/tool.sh'])
  this.values.set('BASE', BASE)
})

Given(literal('その後、main に追加された commit が、`plugins/pecot-tools/cli/src/` だけを変更している'), function (this: CiWorld) {
  changedBetween(this, FAILED, HEAD, ['plugins/pecot-tools/cli/src/index.ts'])
  changedBetween(this, BASE, HEAD, ['libs/ci/bin/tool.sh', 'plugins/pecot-tools/cli/src/index.ts'])
})

for (const { workflow, step } of [
  { workflow: 'ci.yml', step: '`ci.yml` が、PR のテストスイートを実行する' },
  { workflow: 'system-integration.yml', step: '`system-integration.yml` が、main のテストスイートを実行する' },
]) {
  When(literal(step), function (this: CiWorld, command: string) {
    runCommand(this, command, { ...selection(workflow, 'tests'), PRE_COMMIT_TO_REF: HEAD })
  })
}

for (const { workflow, step } of [
  { workflow: 'ci.yml', step: '`ci.yml` が、PR のテストスイートの一覧を作成する' },
  { workflow: 'ci.yml', step: '`ci.yml` が、マージキューのテストスイートの一覧を作成する' },
  { workflow: 'system-integration.yml', step: '`system-integration.yml` が、main のテストスイートの一覧を作成する' },
]) {
  When(literal(step), function (this: CiWorld, command: string) {
    assert.match(String(workflowStep(workflow, 'lanes', 'Derive base and head SHAs')['uses']), /^nrwl\/nx-set-shas@/)
    this.values.set('HEAD', HEAD)
    runCommand(this, command, selection(workflow, 'lanes'))
  })
}

for (const name of ['システムテストのシナリオ', 'システム統合テストのシナリオ']) {
  Then(`${name}が実行される`, function (this: CiWorld) {
    assert.ok(executed(this).includes(name), this.last.stdout)
  })
  Then(`${name}が実行されない`, function (this: CiWorld) {
    assert.ok(!executed(this).includes(name), this.last.stdout)
  })
}

Then(/^`([\w:-]+)` が一覧に含まれる$/, function (this: CiWorld, lane: string) {
  assert.ok(listed(this).includes(lane), this.last.stdout)
})

Then(/^`([\w:-]+)` が一覧に含まれない$/, function (this: CiWorld, lane: string) {
  assert.ok(!listed(this).includes(lane), this.last.stdout)
})

Then(literal('`ci:test-features` と `pecot-tools:test-features-aws` が一覧に含まれる'), function (this: CiWorld) {
  assert.deepEqual(listed(this), ['ci:test-features', 'pecot-tools:test-features-aws'])
})
