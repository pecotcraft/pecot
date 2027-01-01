/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { installFakeResponses, shellQuote, unexpectedFakeCalls } from '../../../../workflow-core/tests/_helpers/fake-executables.js'
import { installGit, REPO_ROOT, RUN_SCENARIOS, runCommand, writeFixture } from './world.js'
import type { FeatureRunWorld } from './world.js'

const WORKFLOW_STEPS = path.join(REPO_ROOT, 'libs/repo/scenario-runs/src/cucumber-github/workflows.ts')
// テスト用のシナリオの片付けが接続する
const GITHUB_MCP_SERVER = path.join(REPO_ROOT, 'libs/repo/scenario-runs/tests/fixtures/github-mcp-server.mjs')
const REPOSITORY = 'pecotcraft/pecot-sandbox'
const RUN_ID = 501
const JOB_ID = 601
const WORKFLOW = 'pecot-board-sync.yml'
const FAILED_JOB = 'sync'
const FAILED_STEP = 'Sync the board'
const FAILED_STEP_LINE = 'error: could not write 1 Issue to the board'
const OTHER_STEP_LINE = 'Fetching the repository'

interface RunState {
  readonly log: string
  isLogMissing: boolean
}

const states = new WeakMap<FeatureRunWorld, RunState>()

function stateOf(world: FeatureRunWorld): RunState {
  const state = states.get(world)
  if (state === undefined) throw new Error('先に、失敗するワークフローの実行を用意してください')
  return state
}

function installGithub(world: FeatureRunWorld): void {
  const { log, isLogMissing } = stateOf(world)
  const jobs = {
    jobs: [{
      id: JOB_ID,
      name: FAILED_JOB,
      conclusion: 'failure',
      steps: [
        { name: 'Checkout', conclusion: 'success', started_at: '2026-12-28T16:17:20Z', completed_at: '2026-12-28T16:17:22Z' },
        { name: FAILED_STEP, conclusion: 'failure', started_at: '2026-12-28T16:17:30Z', completed_at: '2026-12-28T16:17:39Z' },
      ],
    }],
  }
  const api = `repos/${REPOSITORY}/actions`
  installFakeResponses(world.fakeBin, 'gh', [
    {
      pattern: `"api -X GET ${api}/workflows/${WORKFLOW}/runs "*`,
      // 題の接頭辞は、テスト用のシナリオが実行ごとに決める
      body: `printf '{"workflow_runs":[{"id":${String(RUN_ID)},"display_title":"%s Issue","event":"issues","status":"completed","conclusion":"failure","head_branch":"main"}]}' "$CUJ_PREFIX"`,
    },
    { pattern: shellQuote(`api ${api}/runs/${String(RUN_ID)}/jobs?per_page=100`), body: `printf '%s' ${shellQuote(JSON.stringify(jobs))}` },
    {
      pattern: shellQuote(`api ${api}/jobs/${String(JOB_ID)}/logs`),
      body: isLogMissing ? 'echo "gh: Not Found (HTTP 404)" >&2; exit 1' : `printf '%s' ${shellQuote(log)}`,
    },
    { pattern: `"api -X GET repos/${REPOSITORY}/issues "*`, body: 'printf \'[]\'' },
  ])
}

Given('シナリオに、ボードを同期するワークフローの実行が成功することの確認がある', function (this: FeatureRunWorld) {
  writeFixture(this, [[
    '  @system-integration @github',
    '  Scenario: ボードを同期する例',
    '    When 利用者が、Issue を閉じる',
    '    Then ワークフローの実行は成功する',
    '',
  ].join('\n')])
  const directory = path.join(this.fixture, 'steps', 'assert')
  mkdirSync(directory, { recursive: true })
  symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(this.runDirectory, 'node_modules'))
  writeFileSync(path.join(directory, 'github.ts'), [
    'import { When } from \'@cucumber/cucumber\'',
    `import { beginOperation } from ${JSON.stringify(WORKFLOW_STEPS)}`,
    'When(\'利用者が、Issue を閉じる\', function () { beginOperation(this, \'pecot-board-sync\', \'issues\') })',
    '',
  ].join('\n'))
})

function failingRun(world: FeatureRunWorld, message: string): void {
  states.set(world, {
    log: [
      `2026-12-28T16:17:21.0000000Z ${OTHER_STEP_LINE}`,
      '2026-12-28T16:17:30.1000000Z ##[group]Run pecotcraft/pecot/actions/board-sync',
      `2026-12-28T16:17:39.0839356Z ##[error]${message}`,
      '',
    ].join('\n'),
    isLogMissing: false,
  })
}

Given('テスト環境で、ボードを同期するワークフローの実行が失敗する', function (this: FeatureRunWorld) {
  failingRun(this, 'Process completed with exit code 1.')
})

Given('失敗した step のログに、Issue をボードに書き込めなかったことが記載されている', function (this: FeatureRunWorld) {
  failingRun(this, FAILED_STEP_LINE)
})

Given('GitHub に、失敗した step のログが無い', function (this: FeatureRunWorld) {
  stateOf(this).isLogMissing = true
})

// test-features-github と同じ test-features.mjs を、テスト用のシナリオで実行する
When('開発者が、ワークフローの実行を確認するシナリオを実行する', function (this: FeatureRunWorld) {
  installGit(this, [
    { pattern: '\'branch --show-current\'', body: 'echo feat/run-logs/1' },
    { pattern: `"clone --quiet https://github.com/${REPOSITORY}.git "*`, body: 'mkdir -p "$4"' },
    { pattern: '"-C "*" config "*', body: ':' },
  ])
  installGithub(this)
  const run = runCommand(this, RUN_SCENARIOS, REPO_ROOT, {
    GH_TOKEN: 'dummy',
    PECOT_CI_SANDBOX_WRITER_APP_CLIENT_ID: '',
    PECOT_CI_SANDBOX_WRITER_APP_PRIVATE_KEY: '',
    PECOT_CUJ_ISSUE: '1',
    PECOT_GITHUB_MCP_SERVER: GITHUB_MCP_SERVER,
    PECOT_SANDBOX_REPOSITORY: REPOSITORY,
  })
  this.output = run.output
  this.exitCode = run.exitCode
  this.attach(this.output, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
  const unexpected = ['git', 'gh'].flatMap(name => unexpectedFakeCalls(this.fakeBin, name))
  if (unexpected.length > 0) throw new Error(`git か gh の呼び出しが想定と違います: ${unexpected.join(', ')}`)
  if (this.exitCode === 0) throw new Error(`実行の結論が期待と異なるのに、コマンドが成功しました。出力:\n${this.output}`)
})

function expectOutput(world: FeatureRunWorld, text: string): void {
  if (!world.output.includes(text)) throw new Error(`出力に「${text}」がありません:\n${world.output}`)
}

Then('失敗した job と step の名前が出力される', function (this: FeatureRunWorld) {
  expectOutput(this, `${FAILED_JOB} の job の「${FAILED_STEP}」の step`)
})

Then('失敗した step のログの、Issue をボードに書き込めなかったことが出力される', function (this: FeatureRunWorld) {
  expectOutput(this, FAILED_STEP_LINE)
  if (this.output.includes(OTHER_STEP_LINE)) throw new Error(`失敗していない step のログが出力されています:\n${this.output}`)
})

Then('実行の結論として、失敗が出力される', function (this: FeatureRunWorld) {
  expectOutput(this, `${WORKFLOW} の実行に、success で終わったものがありません`)
  expectOutput(this, '(issues, completed, failure)')
})

Then('ログを取得できない理由として、GitHub にログの無いことが出力される', function (this: FeatureRunWorld) {
  expectOutput(this, 'HTTP 404')
})
