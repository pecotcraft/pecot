/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'
import { parse } from 'yaml'

import type { ScenarioRecord } from '../../../scenario-runs/src/domain/record.ts'
import { writeScenarioRecord } from '../../../scenario-runs/src/infra/files.ts'
import { AT_10, AT_11, blobOf, commitAll, createSkillRepository, evalRunRecord, git, mergeRecordsOfTwoPulls, PR_SKILL, WORKFLOW_FEATURES, write } from '../../../scenario-runs/features/steps/run-records.ts'
import { featureRun, REPO_ROOT } from '../../../scenario-runs/features/steps/feature-run.ts'
import type { FeatureRun } from '../../../scenario-runs/features/steps/feature-run.ts'
import type { CiWorld } from './world.ts'

const WORKFLOW = path.join(REPO_ROOT, '.github/workflows/release.yml')
const SCRIPT = 'tools/ci/bin/release-scenarios.sh'
const SECTION = '### 再実行の残ったシナリオ'
const TOOLS_FEATURES = 'plugins/pecot-tools/features'
const SKILL = 'plugins/pecot-workflow/skills/w-pr/SKILL.md'
const TOOLS_SKILL = 'plugins/pecot-tools/README.md'
const TOOLS_CONTENT = '変わっていない\n'

interface Step {
  readonly name?: string
  readonly run?: string
  readonly env?: Readonly<Record<string, string>>
  readonly with?: Readonly<Record<string, string>>
}

interface DryRun {
  readonly repository: string
  runExitCode: number
  summaryExitCode: number
  output: string
}

const dryRuns = new WeakMap<FeatureRun, DryRun>()

// release.yml の dry-run の作業ツリーにあたる一時のリポ。Scenario の Given が .feature と記録を足す
function repositoryOf(world: FeatureRun): DryRun {
  const found = dryRuns.get(world)
  if (found !== undefined) return found
  const repository = path.join(world.runDirectory, 'repository')
  mkdirSync(repository, { recursive: true })
  git(repository, 'init', '--quiet', '--initial-branch=main')
  git(repository, 'config', 'user.name', 'test')
  git(repository, 'config', 'user.email', 'test@example.com')
  git(repository, 'config', 'commit.gpgsign', 'false')
  write(path.join(repository, 'README.md'), 'x\n')
  const created: DryRun = { repository, runExitCode: -1, summaryExitCode: -1, output: '' }
  dryRuns.set(world, created)
  return created
}

function assertRecord(file: string, blob: string, kind: 'assert' | 'eval'): ScenarioRecord {
  return {
    kind,
    result: 'passed',
    commit: 'c'.repeat(40),
    executed_at: '2026-12-10T00:00:00.000Z',
    read_files: { known: true, files: [{ path: file, blob }] },
    // eslint-disable-next-line unicorn/no-null -- 記録の JSON の null（data-model）
    eval: kind === 'eval' ? { runs: 3, pass_rate: 1, threshold: 1, previous_pass_rate: null } : null,
  }
}

function writeRecord(repository: string, features: string, id: string, record: ScenarioRecord): void {
  writeScenarioRecord(repository, `${features}/sample.feature`, id, record)
}

// 2 つの Given が 1 つずつ追加する、pecot-workflow のシナリオ
const UNRECORDED_SCENARIO = ['Feature: 試しの機能', '', '  @system', '  Scenario: 記録の無いシナリオ', '    Given 前提がある', '']
const EVAL_SCENARIO_ID = '@scenario-sample-002'
const EVAL_SCENARIO = [`  @system @eval ${EVAL_SCENARIO_ID}`, '  Scenario: スキルを読むシナリオ', '    Given 前提がある', '']

function writeWorkflowFeature(repository: string, lines: readonly string[]): void {
  write(path.join(repository, WORKFLOW_FEATURES, 'sample.feature'), lines.join('\n'))
}

Given('pecot-workflow に、実行の記録の無い @system のシナリオがある', function (this: CiWorld) {
  const { repository } = repositoryOf(featureRun(this))
  writeWorkflowFeature(repository, UNRECORDED_SCENARIO)
})

Given('pecot-workflow に、実行の記録の後にスキルが変更された @eval のシナリオがある', function (this: CiWorld) {
  const { repository } = repositoryOf(featureRun(this))
  writeWorkflowFeature(repository, [...UNRECORDED_SCENARIO, ...EVAL_SCENARIO])
  write(path.join(repository, SKILL), '書き換えたスキル\n')
  writeRecord(repository, WORKFLOW_FEATURES, EVAL_SCENARIO_ID, assertRecord(SKILL, blobOf(repository, '前のスキル\n'), 'eval'))
})

Given('pecot-tools のすべての @system のシナリオに、実行の記録がある', function (this: CiWorld) {
  const state = featureRun(this)
  const { repository } = repositoryOf(state)
  write(path.join(repository, TOOLS_FEATURES, 'sample.feature'), ['Feature: 試しの機能', '', '  @system @scenario-sample-001', '  Scenario: 記録のあるシナリオ', '    Given 前提がある', ''].join('\n'))
  write(path.join(repository, TOOLS_SKILL), TOOLS_CONTENT)
  writeRecord(repository, TOOLS_FEATURES, '@scenario-sample-001', assertRecord(TOOLS_SKILL, blobOf(repository, TOOLS_CONTENT), 'assert'))
})

Given('pecot-tools のファイルが、実行の記録の後に変更されていない', function (this: CiWorld) {
  const { repository } = repositoryOf(featureRun(this))
  const current = readFileSync(path.join(repository, TOOLS_SKILL), 'utf8')
  if (current !== TOOLS_CONTENT) throw new Error(`${TOOLS_SKILL} が、実行の記録の後に変更されています`)
})

Given('pecot-workflow の実行の記録が、読み取れない形式になっている', function (this: CiWorld) {
  const state = featureRun(this)
  const { repository } = repositoryOf(state)
  writeWorkflowFeature(repository, [...UNRECORDED_SCENARIO, ...EVAL_SCENARIO])
  write(path.join(repository, WORKFLOW_FEATURES, 'runs', 'sample', 'broken.json'), 'not json\n')
})

function stepNamed(name: string): Step {
  // eslint-disable-next-line no-restricted-syntax -- このリポの release.yml の形を読む
  const workflow = parse(readFileSync(WORKFLOW, 'utf8')) as { readonly jobs: Readonly<Record<string, { readonly steps: readonly Step[] }>> }
  const found = Object.values(workflow.jobs).flatMap(job => job.steps).find(step => step.name === name)
  if (found === undefined) throw new Error(`release.yml に step「${name}」がありません`)
  return found
}

// nx release の代わり。dry-run の案の代わりの 1 行を出して成功する
const FAKE_PNPM = '#!/usr/bin/env bash\necho "NX  dry-run: $*"\n'

const NX_RELEASE_PROJECT = 'pecot-workflow'

// nx release が読む設定。このリポの nx.json と project.json から、pecot-workflow の分だけを写す。GitHub の Release は作らない
function writeReleaseWorkspace(repository: string): void {
  // eslint-disable-next-line no-restricted-syntax -- このリポの nx.json の形を読む
  const nx = JSON.parse(readFileSync(path.join(REPO_ROOT, 'nx.json'), 'utf8')) as { readonly release: { readonly groups: Readonly<Record<string, { readonly version: object, readonly changelog: object }>> } }
  // eslint-disable-next-line no-restricted-syntax -- このリポの project.json の形を読む
  const project = JSON.parse(readFileSync(path.join(REPO_ROOT, 'plugins', NX_RELEASE_PROJECT, 'project.json'), 'utf8')) as { readonly release: object }
  const group = new Map(Object.entries(nx.release.groups)).get(NX_RELEASE_PROJECT)
  if (group === undefined) throw new Error(`nx.json の release.groups に ${NX_RELEASE_PROJECT} がありません`)
  // 脆弱性の確認は、このシナリオの対象でないので、何もしないコマンドに置き換える
  const release = { ...nx.release, groups: { [NX_RELEASE_PROJECT]: { ...group, version: { ...group.version, groupPreVersionCommand: 'true' }, changelog: { ...group.changelog, createRelease: false } } } }
  write(path.join(repository, 'nx.json'), JSON.stringify({ release }))
  write(path.join(repository, 'package.json'), JSON.stringify({ name: 'release-fixture', version: '0.0.0', private: true }))
  // 公開する対象が 1 つも無いと nx release が失敗するので、何もしない target を持たせる
  write(path.join(repository, 'plugins', NX_RELEASE_PROJECT, 'project.json'), JSON.stringify({ name: NX_RELEASE_PROJECT, release: project.release, targets: { 'nx-release-publish': { executor: 'nx:noop' } } }))
  write(path.join(repository, 'plugins', NX_RELEASE_PROJECT, '.claude-plugin', 'plugin.json'), `${JSON.stringify({ name: NX_RELEASE_PROJECT, version: '1.0.0' })}\n`)
  write(path.join(repository, '.nx/version-plans/fix.md'), `---\n${NX_RELEASE_PROJECT}: patch\n---\n\n不具合を直す。\n`)
  write(path.join(repository, '.gitignore'), ['node_modules', '.pecot/', '.nx/cache', '.nx/workspace-data', 'tools/ci/src/release', 'tools/scenario-runs', ''].join('\n'))
  symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(repository, 'node_modules'))
  for (const directory of ['tools/ci/src', 'tools/scenario-runs']) mkdirSync(path.join(repository, directory), { recursive: true })
  const links = ['tools/ci/src/release', 'tools/scenario-runs/bin', 'tools/scenario-runs/src', 'tools/scenario-runs/package.json', 'tools/scenario-runs/node_modules']
  for (const link of links) symlinkSync(path.join(REPO_ROOT, link), path.join(repository, link))
}

// 本番の Run release は origin を読む。release の一時ブランチが無いと答える、空の bare のリポを置く
function addOrigin(world: FeatureRun, repository: string): void {
  const origin = path.join(world.runDirectory, 'origin.git')
  git(world.runDirectory, 'init', '--quiet', '--bare', origin)
  git(repository, 'remote', 'add', 'origin', origin)
}

// 本番の nx release は、実物の nx を実行する
const FAKE_PNPM_RELEASE = '#!/usr/bin/env bash\n[ "$1 $2 $3" = "exec nx release" ] || exit 64\nshift 2\nexec node node_modules/nx/dist/bin/nx.js "$@"\n'
const FAKE_GH = '#!/usr/bin/env bash\n[ "$1 $2" = "auth setup-git" ]\n'

function withoutNxVariables(environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(environment).filter(([name]) => !name.startsWith('NX_')))
}

// main に w-pr の @eval の Scenario がある dry-run のリポ
function skillRepository(world: FeatureRun): void {
  const repository = path.join(world.runDirectory, 'repository')
  createSkillRepository(repository)
  dryRuns.set(world, { repository, runExitCode: -1, summaryExitCode: -1, output: '' })
}

interface RecordSource {
  readonly executedAt: string
  readonly commit: string
  isMatching?: boolean
}

// w-pr の @eval のシナリオの、10 時と 11 時の実行の記録。main に追加する順で並べる
const skillRecords = new WeakMap<FeatureRun, readonly [RecordSource, RecordSource]>()

function skillRecordAt(world: FeatureRun, executedAt: string): RecordSource {
  const found = skillRecords.get(world)?.find(source => source.executedAt === executedAt)
  if (found === undefined) throw new Error('先に、2 つの実行の記録がある Given を実行してください')
  return found
}

// 今の SKILL.md と一致する blob か、違う blob を読んだ記録
function skillRecord(repository: string, { executedAt, commit, isMatching }: RecordSource): ReturnType<typeof evalRunRecord> {
  if (isMatching === undefined) throw new Error(`${executedAt} の記録が、現在のスキルと一致するかが決まっていません`)
  const content = isMatching ? readFileSync(path.join(repository, PR_SKILL), 'utf8') : `前のスキル ${executedAt}\n`
  return evalRunRecord({ commit: commit.repeat(40), executedAt, files: [{ path: PR_SKILL, blob: blobOf(repository, content) }] })
}

// 2 つの実行の記録を、main に追加する
function addSkillRecords(world: FeatureRun): void {
  const sources = skillRecords.get(world)
  if (sources === undefined) return
  const { repository } = repositoryOf(world)
  const [first, second] = sources
  mergeRecordsOfTwoPulls(repository, [skillRecord(repository, first), skillRecord(repository, second)])
}

Given('w-pr の @eval のシナリオに、10 時の実行の記録と 11 時の実行の記録がある', function (this: CiWorld) {
  const state = featureRun(this)
  skillRepository(state)
  skillRecords.set(state, [{ executedAt: AT_10, commit: '1' }, { executedAt: AT_11, commit: '2' }])
})

Given('10 時の実行の記録が、現在のスキルと一致する', function (this: CiWorld) {
  skillRecordAt(featureRun(this), AT_10).isMatching = true
})

Given('10 時の実行の記録が、現在のスキルと一致しない', function (this: CiWorld) {
  skillRecordAt(featureRun(this), AT_10).isMatching = false
})

Given('11 時の実行の記録が、現在のスキルと一致しない', function (this: CiWorld) {
  skillRecordAt(featureRun(this), AT_11).isMatching = false
})

Given('10 時の実行の記録が、11 時の実行の記録より後に、main に追加されている', function (this: CiWorld) {
  const state = featureRun(this)
  skillRecords.set(state, [skillRecordAt(state, AT_11), skillRecordAt(state, AT_10)])
})

// release.yml の Run release の runCmd と Write job summary の run を、dry-run の入力で実行する
function startRelease(world: CiWorld, isDryRun: boolean): void {
  const state = featureRun(world)
  addSkillRecords(state)
  const dryRunInput = String(isDryRun)
  const dryRun = repositoryOf(state)
  const { repository } = dryRun
  cpSync(path.join(REPO_ROOT, SCRIPT), path.join(repository, SCRIPT))
  if (!isDryRun) writeReleaseWorkspace(repository)
  commitAll(repository, 'release input')
  if (!isDryRun) addOrigin(state, repository)
  mkdirSync(path.join(repository, '.pecot/tmp/release'), { recursive: true })
  mkdirSync(state.fakeBin, { recursive: true })
  write(path.join(state.fakeBin, 'pnpm'), isDryRun ? FAKE_PNPM : FAKE_PNPM_RELEASE)
  chmodSync(path.join(state.fakeBin, 'pnpm'), 0o755)
  write(path.join(state.fakeBin, 'gh'), FAKE_GH)
  chmodSync(path.join(state.fakeBin, 'gh'), 0o755)
  const environment = {
    ...withoutNxVariables(process.env),
    NX_DAEMON: 'false',
    BOT_NAME: 'test',
    BOT_EMAIL: 'test@example.com',
    RUN_ID: '1',
    RUN_ATTEMPT: '1',
    PATH: `${state.fakeBin}${path.delimiter}${process.env['PATH'] ?? ''}`,
    SCENARIO_RUNS_BIN: path.join(REPO_ROOT, 'tools/scenario-runs/bin/scenario-runs.mjs'),
    DRY_RUN: dryRunInput,
  }
  const runCommand = (stepNamed('Run release').with?.['runCmd'] ?? '').replaceAll('/workspaces/base/pecot', () => repository)
  const release = spawnSync('bash', ['-c', runCommand], { cwd: repository, encoding: 'utf8', env: environment })
  dryRun.runExitCode = release.status ?? 1
  const summaryStep = stepNamed('Write job summary')
  const summary = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', summaryStep.run ?? ''], {
    cwd: repository,
    encoding: 'utf8',
    env: {
      ...environment,
      ...summaryStep.env,
      DRY_RUN: dryRunInput,
      SHA_INPUT_OUTCOME: 'skipped',
      SHA_VERIFY_OUTCOME: 'skipped',
      PREFLIGHT_OUTCOME: 'success',
      UP_OUTCOME: 'success',
      RUN_OUTCOME: dryRun.runExitCode === 0 ? 'success' : 'failure',
      GITHUB_STEP_SUMMARY: path.join(state.runDirectory, 'step-summary.md'),
    },
  })
  dryRun.summaryExitCode = summary.status ?? 1
  dryRun.output = `${release.stdout}${release.stderr}${summary.stdout}${summary.stderr}`
  world.attach(dryRun.output, { mediaType: 'text/plain', fileName: 'dry-run の出力' })
  if (existsSync(path.join(state.runDirectory, 'step-summary.md'))) {
    world.attach(readFileSync(path.join(state.runDirectory, 'step-summary.md'), 'utf8'), { mediaType: 'text/markdown', fileName: 'job summary' })
  }
}

When('開発者が、リリースの計画の概要を確認する', function (this: CiWorld) {
  startRelease(this, true)
})

When('開発者が、pecot-workflow のリリースを開始する', function (this: CiWorld) {
  startRelease(this, false)
})

function stepSummary(world: FeatureRun): string {
  const file = path.join(world.runDirectory, 'step-summary.md')
  if (!existsSync(file)) throw new Error(`job summary が書かれていません:\n${repositoryOf(world).output}`)
  return readFileSync(file, 'utf8')
}

// 「再実行の残ったシナリオ」の節の、単位の見出しの下の行
function unitLines(summary: string, unit: string): string[] {
  const lines = summary.split('\n')
  const section = lines.indexOf(SECTION)
  if (section === -1) throw new Error(`「${SECTION}」の節がありません:\n${summary}`)
  const heading = lines.indexOf(`#### ${unit}`, section)
  if (heading === -1) throw new Error(`${unit} の見出しがありません:\n${summary}`)
  const rest = lines.slice(heading + 1)
  const end = rest.findIndex(line => line.startsWith('#') || line.startsWith('<details>'))
  return (end === -1 ? rest : rest.slice(0, end)).filter(line => line.trim() !== '')
}

Then('再実行の残ったシナリオとして、pecot-workflow の @eval のシナリオだけが、場所と理由と一緒に表示される', function (this: CiWorld) {
  const state = featureRun(this)
  const lines = unitLines(stepSummary(state), 'pecot-workflow')
  const expected = [
    `- \`${WORKFLOW_FEATURES}/sample.feature:8\` スキルを読むシナリオ (changed)`,
  ]
  if (JSON.stringify(lines) !== JSON.stringify(expected)) throw new Error(`pecot-workflow の下の行が違います: ${JSON.stringify(lines)}`)
})

Then('保存されたリリースの計画に、表示と同じシナリオがある', function (this: CiWorld) {
  const state = featureRun(this)
  const file = path.join(repositoryOf(state).repository, '.pecot/tmp/release/summary.md')
  const summary = readFileSync(file, 'utf8')
  if (JSON.stringify(unitLines(summary, 'pecot-workflow')) !== JSON.stringify(unitLines(stepSummary(state), 'pecot-workflow'))) {
    throw new Error(`summary.md の節が job summary と違います:\n${summary}`)
  }
})

Then('リリースの計画の作成が正常に終了する', function (this: CiWorld) {
  const state = featureRun(this)
  const dryRun = repositoryOf(state)
  if (dryRun.runExitCode !== 0 || dryRun.summaryExitCode !== 0) {
    throw new Error(`dry-run が失敗しました（Run release ${String(dryRun.runExitCode)}・Write job summary ${String(dryRun.summaryExitCode)}）:\n${dryRun.output}`)
  }
  const failed = stepNamed('Write job summary').env?.['MSG_PLAN_FAILED'] ?? ''
  if (stepSummary(state).includes(failed)) throw new Error('job summary に案の作成の失敗が出ています')
})

Then('pecot-tools の再実行の残ったシナリオとして、「なし」が表示される', function (this: CiWorld) {
  const state = featureRun(this)
  const lines = unitLines(stepSummary(state), 'pecot-tools')
  if (JSON.stringify(lines) !== JSON.stringify(['なし'])) throw new Error(`pecot-tools の下の行が「なし」ではありません: ${JSON.stringify(lines)}`)
})

Then('再実行の残ったシナリオを確認できなかったことが表示される', function (this: CiWorld) {
  const lines = unitLines(stepSummary(featureRun(this)), 'pecot-workflow')
  const failed = stepNamed('Write job summary').env?.['MSG_SCENARIOS_FAILED']
  if (failed === undefined || lines[0] !== failed) throw new Error(`確認できなかったことの行がありません: ${JSON.stringify(lines)}`)
})

Then('確認できなかった理由が、1 行で表示される', function (this: CiWorld) {
  const lines = unitLines(stepSummary(featureRun(this)), 'pecot-workflow')
  const errors = lines.filter(line => line.startsWith('scenario-runs: '))
  if (errors.length !== 1) throw new Error(`エラーの 1 行がありません: ${JSON.stringify(lines)}`)
})

Then('再実行の残ったシナリオに、w-pr の @eval のシナリオが含まれない', function (this: CiWorld) {
  const state = featureRun(this)
  const dryRun = repositoryOf(state)
  if (dryRun.runExitCode !== 0 || dryRun.summaryExitCode !== 0) throw new Error(`dry-run が失敗しました:\n${dryRun.output}`)
  const lines = unitLines(stepSummary(state), 'pecot-workflow')
  if (JSON.stringify(lines) !== JSON.stringify(['なし'])) throw new Error(`pecot-workflow の下の行が「なし」ではありません: ${JSON.stringify(lines)}`)
})

// 記録のファイルの名前は <実行の日時>-<commit の先頭 7 桁>-<要件の番号>-<シナリオの番号>.json
function recordFile(executedAt: string, commit: string): string {
  return `${WORKFLOW_FEATURES}/runs/pw-skill-pr/${executedAt.replaceAll(/[-:.]/gu, '')}-${commit.repeat(7)}-001-001.json`
}

// リリースの commit（版の tag）に残った記録のファイル
function expectOnlyRecord(world: FeatureRun, expected: string): void {
  const dryRun = repositoryOf(world)
  if (dryRun.runExitCode !== 0) throw new Error(`リリースが失敗しました:\n${dryRun.output}`)
  const files = git(dryRun.repository, 'ls-tree', '-r', '--name-only', 'pecot-workflow-v1.0.1', '--', `${WORKFLOW_FEATURES}/runs`).split('\n').filter(file => file !== '')
  if (JSON.stringify(files) !== JSON.stringify([expected])) throw new Error(`残った記録が違います: ${JSON.stringify(files)}（期待: ${JSON.stringify([expected])}）`)
}

Then('リリースのコミットに、10 時の実行の記録だけが残る', function (this: CiWorld) {
  const state = featureRun(this)
  expectOnlyRecord(state, recordFile(AT_10, '1'))
})

Then('リリースのコミットに、11 時の実行の記録だけが残る', function (this: CiWorld) {
  const state = featureRun(this)
  expectOnlyRecord(state, recordFile(AT_11, '2'))
})
