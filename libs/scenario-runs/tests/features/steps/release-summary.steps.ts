/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'
import { parse } from 'yaml'

import { REPO_ROOT } from './world.js'
import type { FeatureRunWorld } from './world.js'

const WORKFLOW = path.join(REPO_ROOT, '.github/workflows/release.yml')
const SCRIPT = '.githooks/scripts/release-scenarios.sh'
const SECTION = '### 再実行の残ったシナリオ'
const WORKFLOW_FEATURES = 'plugins/pecot-workflow/cli/tests/features'
const TOOLS_FEATURES = 'plugins/pecot-tools/cli/tests/features'
const SKILL = 'plugins/pecot-workflow/skills/w-pr/SKILL.md'
const TOOLS_SKILL = 'plugins/pecot-tools/README.md'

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

const dryRuns = new WeakMap<FeatureRunWorld, DryRun>()

function git(repository: string, ...arguments_: readonly string[]): string {
  return execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...arguments_], { cwd: repository, encoding: 'utf8' })
}

function write(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

// release.yml の dry-run の作業ツリーにあたる一時のリポ。Scenario の Given が .feature と記録を足す
function repositoryOf(world: FeatureRunWorld): DryRun {
  const found = dryRuns.get(world)
  if (found !== undefined) return found
  const repository = path.join(world.runDirectory, 'repository')
  mkdirSync(repository, { recursive: true })
  git(repository, 'init', '--quiet', '--initial-branch=main')
  write(path.join(repository, 'README.md'), 'x\n')
  const created: DryRun = { repository, runExitCode: -1, summaryExitCode: -1, output: '' }
  dryRuns.set(world, created)
  return created
}

function blobOf(repository: string, content: string): string {
  return execFileSync('git', ['hash-object', '--stdin'], { cwd: repository, input: content, encoding: 'utf8' }).trim()
}

function assertRecord(file: string, blob: string, kind: 'assert' | 'eval'): unknown {
  return {
    kind,
    result: 'passed',
    commit: 'c'.repeat(40),
    executed_at: '2026-12-10T00:00:00.000Z',
    read_files: { known: true, files: [{ path: file, blob }] },
    // eslint-disable-next-line unicorn/no-null -- 記録の JSON の null（data-model）
    eval: kind === 'eval' ? { runs: 3, pass_rate: 1, threshold: 0.66, without_plugin_pass_rate: 0.33, previous_pass_rate: null } : null,
  }
}

function writeRecord(repository: string, features: string, scenarios: Readonly<Record<string, unknown>>): void {
  write(path.join(repository, features, 'runs', 'sample.json'), `${JSON.stringify({ schema: 2, feature: `${features}/sample.feature`, scenarios }, undefined, 2)}\n`)
}

const WORKFLOW_FEATURE = [
  'Feature: 試しの機能',
  '',
  '  @system',
  '  Scenario: 記録の無いシナリオ',
  '    Given 前提がある',
  '',
  '  @system @eval',
  '  Scenario: スキルを読むシナリオ',
  '    Given 前提がある',
  '',
].join('\n')

Given('pecot-workflow に、記録の無いシナリオと、読み込んだファイルの変わった @eval のシナリオがある', function (this: FeatureRunWorld) {
  const { repository } = repositoryOf(this)
  write(path.join(repository, WORKFLOW_FEATURES, 'sample.feature'), WORKFLOW_FEATURE)
  write(path.join(repository, SKILL), '書き換えたスキル\n')
  writeRecord(repository, WORKFLOW_FEATURES, { スキルを読むシナリオ: assertRecord(SKILL, blobOf(repository, '前のスキル\n'), 'eval') })
})

Given('pecot-tools の @system のシナリオは、すべて記録があり、ファイルが変わっていない', function (this: FeatureRunWorld) {
  const { repository } = repositoryOf(this)
  write(path.join(repository, TOOLS_FEATURES, 'sample.feature'), ['Feature: 試しの機能', '', '  @system', '  Scenario: 記録のあるシナリオ', '    Given 前提がある', ''].join('\n'))
  write(path.join(repository, TOOLS_SKILL), '変わっていない\n')
  writeRecord(repository, TOOLS_FEATURES, { 記録のあるシナリオ: assertRecord(TOOLS_SKILL, blobOf(repository, '変わっていない\n'), 'assert') })
})

Given('pecot-workflow の記録のファイルが、JSON として読めない', function (this: FeatureRunWorld) {
  const { repository } = repositoryOf(this)
  write(path.join(repository, WORKFLOW_FEATURES, 'sample.feature'), WORKFLOW_FEATURE)
  write(path.join(repository, WORKFLOW_FEATURES, 'runs', 'sample.json'), 'not json\n')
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

// release.yml の Run release の runCmd と Write job summary の run を、dry-run の入力で実行する
When('利用者が release.yml を次の入力で起動する', function (this: FeatureRunWorld, block: string) {
  const match = /^dry-run=(true|false)$/u.exec(block.trim())
  if (match?.[1] === undefined) throw new Error(`dry-run=<true|false> ではありません: ${block}`)
  const dryRunInput = match[1]
  const dryRun = repositoryOf(this)
  const { repository } = dryRun
  cpSync(path.join(REPO_ROOT, SCRIPT), path.join(repository, SCRIPT))
  git(repository, 'add', '--all')
  git(repository, 'commit', '--quiet', '--message', 'dry-run')
  mkdirSync(path.join(repository, '.pecot/tmp/release'), { recursive: true })
  mkdirSync(this.fakeBin, { recursive: true })
  write(path.join(this.fakeBin, 'pnpm'), FAKE_PNPM)
  chmodSync(path.join(this.fakeBin, 'pnpm'), 0o755)
  const environment = {
    ...process.env,
    PATH: `${this.fakeBin}${path.delimiter}${process.env['PATH'] ?? ''}`,
    SCENARIO_RUNS_BIN: path.join(REPO_ROOT, 'libs/scenario-runs/bin/scenario-runs.mjs'),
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
      GITHUB_STEP_SUMMARY: path.join(this.runDirectory, 'step-summary.md'),
    },
  })
  dryRun.summaryExitCode = summary.status ?? 1
  dryRun.output = `${release.stdout}${release.stderr}${summary.stdout}${summary.stderr}`
  this.attach(dryRun.output, { mediaType: 'text/plain', fileName: 'dry-run の出力' })
  if (existsSync(path.join(this.runDirectory, 'step-summary.md'))) {
    this.attach(readFileSync(path.join(this.runDirectory, 'step-summary.md'), 'utf8'), { mediaType: 'text/markdown', fileName: 'job summary' })
  }
})

function stepSummary(world: FeatureRunWorld): string {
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

Then('job summary の「再実行の残ったシナリオ」の節で、pecot-workflow の見出しの下に 2 つのシナリオが `.feature` の場所と理由つきで並ぶ', function (this: FeatureRunWorld) {
  const lines = unitLines(stepSummary(this), 'pecot-workflow')
  const expected = [
    `- \`${WORKFLOW_FEATURES}/sample.feature:4\` 記録の無いシナリオ (no-record)`,
    `- \`${WORKFLOW_FEATURES}/sample.feature:8\` スキルを読むシナリオ (changed)`,
  ]
  if (JSON.stringify(lines) !== JSON.stringify(expected)) throw new Error(`pecot-workflow の下の行が違います: ${JSON.stringify(lines)}`)
})

Then('artifact `release-plan` の `summary.md` にも、同じ節が入る', function (this: FeatureRunWorld) {
  const file = path.join(repositoryOf(this).repository, '.pecot/tmp/release/summary.md')
  const summary = readFileSync(file, 'utf8')
  if (JSON.stringify(unitLines(summary, 'pecot-workflow')) !== JSON.stringify(unitLines(stepSummary(this), 'pecot-workflow'))) {
    throw new Error(`summary.md の節が job summary と違います:\n${summary}`)
  }
})

Then('dry-run は成功で終わる', function (this: FeatureRunWorld) {
  const dryRun = repositoryOf(this)
  if (dryRun.runExitCode !== 0 || dryRun.summaryExitCode !== 0) {
    throw new Error(`dry-run が失敗しました（Run release ${String(dryRun.runExitCode)}・Write job summary ${String(dryRun.summaryExitCode)}）:\n${dryRun.output}`)
  }
  const failed = stepNamed('Write job summary').env?.['MSG_PLAN_FAILED'] ?? ''
  if (stepSummary(this).includes(failed)) throw new Error('job summary に案の作成の失敗が出ています')
})

Then('job summary の pecot-tools の見出しの下に「なし」と出る', function (this: FeatureRunWorld) {
  const lines = unitLines(stepSummary(this), 'pecot-tools')
  if (JSON.stringify(lines) !== JSON.stringify(['なし'])) throw new Error(`pecot-tools の下の行が「なし」ではありません: ${JSON.stringify(lines)}`)
})

Then('「再実行の残ったシナリオ」の節に、求められなかったことと、エラーの 1 行が出る', function (this: FeatureRunWorld) {
  const lines = unitLines(stepSummary(this), 'pecot-workflow')
  const failed = stepNamed('Write job summary').env?.['MSG_SCENARIOS_FAILED']
  if (failed === undefined || lines[0] !== failed) throw new Error(`求められなかったことの行がありません: ${JSON.stringify(lines)}`)
  const errors = lines.filter(line => line.startsWith('scenario-runs: '))
  if (errors.length !== 1) throw new Error(`エラーの 1 行がありません: ${JSON.stringify(lines)}`)
})
