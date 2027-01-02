/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリとリポの中 */
import assert from 'node:assert/strict'
import { copyFileSync, cpSync, existsSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

import { Given, Then, When } from '@cucumber/cucumber'

import { failAddedTests, runCiTests } from './ci-tests.ts'
import type { CiWorld } from './world.ts'
import { DOUBLES, literal, PEELED, record, REPOSITORY, respondGit, workflowJob, workflowStep, writeFile } from './world.ts'

const BASE = 'a'.repeat(40)
const FAILED = 'c'.repeat(40)
const HEAD = 'b'.repeat(40)
// PR の CI が使用した main の commit。マージキューの base より古い
const PR_MAIN = 'd'.repeat(40)
const CUCUMBER = path.join(REPOSITORY, 'node_modules/@cucumber/cucumber/bin/cucumber.js')
const PROJECT_FILES = ['tools/ci/project.json', 'tools/scenario-runs/project.json', 'plugins/pecot-tools/project.json', 'plugins/pecot-visual/project.json', 'plugins/pecot-workflow/project.json']
const PROJECT_PATTERNS = '.claude/skills/project.json .githooks/project.json libs/*/project.json packages/*/project.json tools/*/project.json plugins/*/project.json'
const BATS_FILE = 'tools/ci/tests/sample.bats'
const SYSTEM_SCENARIO = 'システムテストのシナリオ'
const MAIN_SCENARIO = 'システム統合テストのシナリオ'
const ADDED_SCENARIO = '追加したシナリオ'
const MAIN_TEST = 'main にあるシステム統合テスト'
const ADDED_TEST = '追加したテスト (npm の実物)'
// 呼び出し元の CI の job の変数で、結果が変わらないようにする
const JOB_VARIABLES = ['PECOT_TEST_LEVELS', 'PECOT_ADDED_TESTS', 'PECOT_TEST_FEATURES_SCENARIOS', 'NX_BASE', 'NX_HEAD', 'NO_PREV', 'PECOT_NX_LANE', 'PECOT_NX_CI', 'PECOT_CI_NX_CACHE', 'NX_SKIP_NX_CACHE', 'NX_SELF_HOSTED_REMOTE_CACHE_SERVER', 'NX_SELF_HOSTED_REMOTE_CACHE_ACCESS_TOKEN']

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
  return { runtime: `node tools/scenario-runs/bin/system-pickles.mjs hash ${directory}` }
}

function feature(scenarios: Readonly<Record<string, string>>): string {
  const lines = Object.entries(scenarios).flatMap(([name, tag]) => [`  ${tag}`, `  Scenario: ${name}`, '    Given 前提がある', '    When 操作する', '    Then 結果になる', ''])
  return ['Feature: 試しの機能', '', ...lines].join('\n')
}

// 設定のファイルと同じディレクトリにあるファイルのパスを返す関数
const BESIDE_CONFIG = [
  'import { fileURLToPath } from \'node:url\'',
  'const beside = name => fileURLToPath(new URL(name, import.meta.url))',
]

// ci の cucumber.mjs の設定のうち、.feature と step 定義と出力だけを、試しのものに替える
function writeCiCucumber(world: CiWorld, directory: string): void {
  const shared = pathToFileURL(path.join(REPOSITORY, 'tools/ci/features/cucumber.mjs')).href
  writeFile(path.join(directory, 'cucumber.mjs'), [
    ...BESIDE_CONFIG,
    `import shared from ${JSON.stringify(shared)}`,
    'const { formatOptions, ...config } = shared',
    'export default { ...config, import: [beside(\'steps.mjs\')], paths: [beside(\'*.feature\')], format: [\'progress\'] }',
    '',
  ].join('\n'))
  writeSteps(world, directory)
}

// プラグインの cucumber.mjs と同じく、profile を返す関数にする
function writePluginCucumber(world: CiWorld, directory: string): void {
  const levels = pathToFileURL(path.join(REPOSITORY, 'tools/scenario-runs/src/cucumber/test-levels.mjs')).href
  writeFile(path.join(directory, 'cucumber.mjs'), [
    ...BESIDE_CONFIG,
    `import { takeTestLevelTags } from ${JSON.stringify(levels)}`,
    'export default () => ({ default: { import: [beside(\'steps.mjs\')], paths: [beside(\'*.feature\')], tags: takeTestLevelTags(), format: [\'progress\'] } })',
    '',
  ].join('\n'))
  writeSteps(world, directory)
}

function bats(world: CiWorld, tests: readonly string[]): string {
  const { executed } = workspace(world)
  return ['# bats file_tags=feature:CI-WORKFLOW-RELEASE,system-integration', '', ...tests.flatMap(name => [`@test "${name}" {`, String.raw`    printf '%s\n' "${name}" >> ${JSON.stringify(executed)}`, '}', ''])].join('\n')
}

// 実行したシナリオの名前を記録する step 定義
function writeSteps(world: CiWorld, directory: string): void {
  const { executed } = workspace(world)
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

const FEATURES = [
  { directory: 'tools/ci/features', prefix: 'CI-ALL-TEST' },
  { directory: 'tools/scenario-runs/features', prefix: 'SCENARIO_RUNS-ALL-TEST' },
  { directory: 'plugins/pecot-tools/features', prefix: 'PT-ALL-TEST' },
  { directory: 'plugins/pecot-workflow/features', prefix: 'PW-ALL-TEST' },
]

// main にある .feature
function mainFeature(prefix: string): string {
  return feature({ [SYSTEM_SCENARIO]: `@system @${prefix}-001-001`, [MAIN_SCENARIO]: `@system-integration @${prefix}-001-002` })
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
  const outside = `node ${path.join(REPOSITORY, 'tools/scenario-runs/bin/test-features.mjs')} --project`
  project('tools/ci/project.json', 'ci', { 'test-features': commandTarget(`${cucumber} --tags 'not @github'`, ['{projectRoot}/bin/**/*', '{projectRoot}/features/**/*'], 'tools/ci') })
  project('tools/scenario-runs/project.json', 'scenario-runs', {
    'test-lib': commandTarget('echo test-lib', ['{projectRoot}/src/**/*'], 'tools/scenario-runs'),
    'test-features': commandTarget(cucumber, ['{projectRoot}/src/**/*', '{projectRoot}/features/**/*'], 'tools/scenario-runs'),
  })
  project('plugins/pecot-tools/project.json', 'pecot-tools', { 'test-features-aws': commandTarget(`${outside} pecot-tools`, ['{projectRoot}/cli/src/**/*', pickles('plugins/pecot-tools/features')], '.') })
  project('plugins/pecot-workflow/project.json', 'pecot-workflow', { 'test-features-github': commandTarget(`${outside} pecot-workflow`, ['{projectRoot}/cli/src/**/*', pickles('plugins/pecot-workflow/features')], '.') })
  project('plugins/pecot-visual/project.json', 'pecot-visual', { 'test-release': { ...commandTarget(`bash tools/ci/src/test_report/bats/run.sh ${BATS_FILE}`, ['{projectRoot}/cli/**/*'], '.'), metadata: { systemIntegrationTests: [BATS_FILE] } } })
  for (const { directory, prefix } of FEATURES) writeFile(path.join(repository, directory, 'sample.feature'), mainFeature(prefix))
  writeCiCucumber(world, path.join(repository, 'tools/ci/features'))
  writePluginCucumber(world, path.join(repository, 'plugins/pecot-tools/features'))
  writePluginCucumber(world, path.join(repository, 'plugins/pecot-workflow/features'))
  writeFile(path.join(repository, BATS_FILE), bats(world, [MAIN_TEST]))
  for (const name of ['bats', 'allure-result.sh']) cpSync(path.join(REPOSITORY, 'tools/ci/src/test_report', name), path.join(repository, 'tools/ci/src/test_report', name), { recursive: true })
  symlinkSync(path.join(DOUBLES, 'parallel.sh'), path.join(world.subdirectory('parallel-bin'), 'parallel'))
  world.prependPath(path.join(world.directory, 'parallel-bin'))
  for (const file of ['tools/ci/bin/tool.sh', 'tools/scenario-runs/src/index.ts', 'plugins/pecot-tools/cli/src/index.ts', 'plugins/pecot-workflow/cli/src/index.ts']) writeFile(path.join(repository, file), 'v1\n')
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
    [`ls-files -z -- plugins/*/project.json libs/*/project.json packages/*/project.json tools/*/project.json`]: [{ stdout: PROJECT_FILES.map(file => `${file}\0`).join('') }],
    [`ls-files -z -- ${PROJECT_PATTERNS}`]: [{ stdout: PROJECT_FILES.map(file => `${file}\0`).join('') }],
    ...Object.fromEntries(['plugins/pecot-tools/features', 'plugins/pecot-workflow/features'].map(directory => [
      `diff --name-only --no-renames -z ${base} ${head} -- ${directory}`, [{ stdout: features.filter(file => file.startsWith(`${directory}/`)).map(file => `${file}\0`).join('') }],
    ])),
    [`diff --name-only --no-renames -z ${base} ${head}`]: [{ stdout: listed }],
    'remote -v': [{}],
    '--version': [{ stdout: 'git version 2.54.0\n' }],
    'hash-object pnpm-lock.yaml': [{ status: 128 }],
  })
}

// git show の応答。undefined は、commit にファイルが無いことを表す
function shown(content: string | undefined): { stdout: string } | { status: number } {
  return content === undefined ? { status: 128 } : { stdout: content }
}

// PR が変更した後のファイルを、作業ツリーと head の commit に配置する。undefined は、ファイルが無いことを表す
function changeFiles(world: CiWorld, files: Readonly<Record<string, string | undefined>>): void {
  changedBetween(world, BASE, HEAD, Object.keys(files))
  const { repository } = workspace(world)
  for (const [file, after] of Object.entries(files)) {
    const absolute = path.join(repository, file)
    const before = existsSync(absolute) ? readFileSync(absolute, 'utf8') : undefined
    respondGit(world, { [`show ${BASE}:${file}`]: [shown(before)], [`show ${HEAD}:${file}`]: [shown(after)] })
    if (after === undefined) rmSync(absolute)
    else writeFile(absolute, after)
  }
}

function mainFile(world: CiWorld, file: string): string {
  return readFileSync(path.join(createWorkspace(world), file), 'utf8')
}

// PR が、システム統合テストのシナリオを 1 つ追加した状態にする
function addScenario(world: CiWorld, directory: string, prefix: string): void {
  const file = `${directory}/sample.feature`
  const added = feature({ [ADDED_SCENARIO]: `@system-integration @${prefix}-001-003` }).split('\n').slice(2).join('\n')
  changeFiles(world, { [file]: `${mainFile(world, file)}\n${added}` })
}

// ワークフローの job が指定する、実行するテストレベル
function selection(workflow: string, job: string): Record<string, string> {
  const { env } = workflowJob(workflow, job)
  const value = env === undefined ? undefined : record(env)['PECOT_TEST_LEVELS']
  return typeof value === 'string' ? { PECOT_TEST_LEVELS: value } : {}
}

function runCommand(world: CiWorld, command: string, environment: Readonly<Record<string, string>>): void {
  const [script = '', ...arguments_] = command.split(' ')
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

for (const step of ['PR が、CI の処理を変更している', 'CI の処理を変更した commit が、main に追加された']) {
  Given(step, function (this: CiWorld) {
    changedBetween(this, BASE, HEAD, ['tools/ci/bin/tool.sh'])
  })
}

Given(literal('`ci:test-features` に、システムテストのシナリオとシステム統合テストのシナリオがある'), function (this: CiWorld) {
  const source = readFileSync(path.join(workspace(this).repository, 'tools/ci/features/sample.feature'), 'utf8')
  assert.deepEqual(source.match(/@system[\w-]*/g), ['@system', '@system-integration'])
})

Given(literal('PR が、`pecot-workflow:test-features-github` のシステム統合テストのシナリオを 1 つだけ変更している'), function (this: CiWorld) {
  const file = 'plugins/pecot-workflow/features/sample.feature'
  const before = mainFile(this, file)
  const start = before.indexOf('@system-integration')
  changeFiles(this, { [file]: before.slice(0, start) + before.slice(start).replace('結果になる', '変更後の結果になる') })
  this.values.set('BASE', BASE)
})

Given('マージキューの PR が、シナリオの実行を記録する処理を変更している', function (this: CiWorld) {
  changedBetween(this, BASE, HEAD, ['tools/scenario-runs/src/index.ts'])
  this.values.set('BASE', BASE)
})

Given(literal('`scenario-runs:test-features` のシナリオが、すべてシステム統合テストになっている'), function (this: CiWorld) {
  writeFile(path.join(workspace(this).repository, 'tools/scenario-runs/features/sample.feature'), feature({ システム統合テストのシナリオ: '@system-integration' }))
})

// 失敗した実行の commit は、nx-set-shas の base にならない。base は、最後に成功した実行の commit のままになる
Given('CI の処理を変更した commit のシステム統合テストが、main で失敗した', function (this: CiWorld) {
  changedBetween(this, BASE, FAILED, ['tools/ci/bin/tool.sh'])
  this.values.set('BASE', BASE)
})

Given('その後に、pecot-tools のソースコードだけを変更した commit が、main に追加された', function (this: CiWorld) {
  changedBetween(this, FAILED, HEAD, ['plugins/pecot-tools/cli/src/index.ts'])
  changedBetween(this, BASE, HEAD, ['tools/ci/bin/tool.sh', 'plugins/pecot-tools/cli/src/index.ts'])
})

for (const { lane, directory } of [
  { lane: 'pecot-workflow:test-features-github', directory: 'plugins/pecot-workflow/features' },
  { lane: 'pecot-tools:test-features-aws', directory: 'plugins/pecot-tools/features' },
]) {
  Given(literal(`main に、\`${lane}\` のシステム統合テストのシナリオがある`), function (this: CiWorld) {
    assert.ok(mainFile(this, `${directory}/sample.feature`).includes(`Scenario: ${MAIN_SCENARIO}`))
  })
}

Given(literal('main に、`ci:test-features` のシステムテストのシナリオがある'), function (this: CiWorld) {
  assert.ok(mainFile(this, 'tools/ci/features/sample.feature').includes(`Scenario: ${SYSTEM_SCENARIO}`))
})

Given(literal('main に、`pecot-visual:test-release` のシステム統合テストの bats のファイルがある'), function (this: CiWorld) {
  assert.ok(mainFile(this, BATS_FILE).includes(`@test "${MAIN_TEST}"`))
})

// 別の .feature に移動したシナリオには、移動先の識別子を付与し直す
Given(literal('PR が、そのシナリオを、ほかの `.feature` に移動している'), function (this: CiWorld) {
  const directory = 'plugins/pecot-workflow/features'
  changeFiles(this, {
    [`${directory}/sample.feature`]: feature({ [SYSTEM_SCENARIO]: '@system @PW-ALL-TEST-001-001' }),
    [`${directory}/moved.feature`]: feature({ [MAIN_SCENARIO]: '@system-integration @PW-ALL-COMMON-001-001' }),
  })
})

for (const { step, directory, prefix, prMain } of [
  { step: 'PR が、`pecot-workflow:test-features-github` に、システム統合テストのシナリオを 1 つ追加している', directory: 'plugins/pecot-workflow/features', prefix: 'PW-ALL-TEST', prMain: '' },
  { step: 'マージキューの PR が、`pecot-tools:test-features-aws` に、システム統合テストのシナリオを 1 つ追加している', directory: 'plugins/pecot-tools/features', prefix: 'PT-ALL-TEST', prMain: BASE },
  // find-pr-ci-base.sh は、fork の PR の CI の実行を出力しない
  { step: 'マージキューの fork の PR が、`pecot-workflow:test-features-github` に、システム統合テストのシナリオを 1 つ追加している', directory: 'plugins/pecot-workflow/features', prefix: 'PW-ALL-TEST', prMain: '' },
]) {
  Given(literal(step), function (this: CiWorld) {
    addScenario(this, directory, prefix)
    this.values.set('PR_MAIN', prMain)
  })
}

Given(literal('PR の CI で、`pecot-workflow:test-features-github` に追加したシステム統合テストのシナリオが失敗している'), function (this: CiWorld) {
  addScenario(this, 'plugins/pecot-workflow/features', 'PW-ALL-TEST')
  failAddedTests(this, { event: 'pull_request', base: BASE, head: HEAD, prMain: '', cwd: workspace(this).repository })
})

Given(literal('マージキューの CI で、`pecot-tools:test-features-aws` に追加したシステム統合テストのシナリオが失敗している'), function (this: CiWorld) {
  addScenario(this, 'plugins/pecot-tools/features', 'PT-ALL-TEST')
  changedBetween(this, PR_MAIN, BASE, ['tools/ci/bin/tool.sh'])
  failAddedTests(this, { event: 'merge_group', base: BASE, head: HEAD, prMain: PR_MAIN, cwd: workspace(this).repository })
})

Given('PR が、その bats のファイルに、テストを 1 つ追加している', function (this: CiWorld) {
  changeFiles(this, { [BATS_FILE]: bats(this, [MAIN_TEST, ADDED_TEST]) })
})

Given('PR が、そのシナリオのテストレベルを、システム統合テストに変更している', function (this: CiWorld) {
  const file = 'tools/ci/features/sample.feature'
  changeFiles(this, { [file]: mainFile(this, file).replace('@system ', '@system-integration ') })
})

When('GitHub が、PR のテストスイートの実行を開始する', function (this: CiWorld) {
  runCiTests(this, { event: 'pull_request', base: BASE, head: HEAD, prMain: '', cwd: workspace(this).repository })
})

When('GitHub が、マージキューのテストスイートの実行を開始する', function (this: CiWorld) {
  runCiTests(this, { event: 'merge_group', base: BASE, head: HEAD, prMain: this.value('PR_MAIN'), cwd: workspace(this).repository })
})

When('GitHub が、main のテストスイートの実行を開始する', function (this: CiWorld) {
  runCommand(this, 'tools/ci/bin/run-affected-tests.sh', { ...selection('system-integration.yml', 'tests'), PRE_COMMIT_TO_REF: HEAD })
})

for (const { workflow, step } of [
  { workflow: 'ci.yml', step: 'GitHub が、PR で実行するテストスイートの選択を開始する' },
  { workflow: 'ci.yml', step: 'GitHub が、マージキューで実行するテストスイートの選択を開始する' },
  { workflow: 'system-integration.yml', step: 'GitHub が、main で実行するテストスイートの選択を開始する' },
]) {
  When(step, function (this: CiWorld) {
    assert.match(String(workflowStep(workflow, 'lanes', 'Derive base and head SHAs')['uses']), /^nrwl\/nx-set-shas@/)
    runCommand(this, `tools/ci/bin/list-test-lanes.sh ${this.value('BASE')} ${HEAD}`, selection(workflow, 'lanes'))
  })
}

for (const { step, name } of [
  { step: 'システムテストのシナリオ', name: SYSTEM_SCENARIO },
  { step: 'システム統合テストのシナリオ', name: MAIN_SCENARIO },
  { step: '追加したシナリオ', name: ADDED_SCENARIO },
  { step: '変更したシナリオ', name: SYSTEM_SCENARIO },
  { step: '追加したテスト', name: ADDED_TEST },
]) {
  Then(`${step}が実行される`, function (this: CiWorld) {
    assert.ok(executed(this).includes(name), this.last.stdout)
  })
}

for (const { step, name } of [
  { step: 'システムテストのシナリオ', name: SYSTEM_SCENARIO },
  { step: 'システム統合テストのシナリオ', name: MAIN_SCENARIO },
  { step: 'main にあるシステム統合テストのシナリオ', name: MAIN_SCENARIO },
  { step: '移動したシナリオ', name: MAIN_SCENARIO },
  { step: 'main にあるシステム統合テスト', name: MAIN_TEST },
]) {
  Then(`${step}が実行されない`, function (this: CiWorld) {
    assert.ok(!executed(this).includes(name), this.last.stdout)
  })
}

Then(/^`([\w:-]+)` が選択される$/, function (this: CiWorld, lane: string) {
  assert.ok(listed(this).includes(lane), this.last.stdout)
})

Then(/^`([\w:-]+)` が選択されない$/, function (this: CiWorld, lane: string) {
  assert.ok(!listed(this).includes(lane), this.last.stdout)
})

Then(literal('`ci:test-features` と `pecot-tools:test-features-aws` だけが選択される'), function (this: CiWorld) {
  assert.deepEqual(listed(this), ['ci:test-features', 'pecot-tools:test-features-aws'])
})
