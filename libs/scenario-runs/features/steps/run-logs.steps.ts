/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { installFakeResponses, shellQuote, unexpectedFakeCalls } from '../../../workflow-core/tests/_helpers/fake-executables.js'
import { installGit, REPO_ROOT, runCommand, writeFixture } from './world.js'
import type { FeatureRunWorld } from './world.js'

const COMMAND = 'pnpm exec nx run pecot-actions:test-features-github'
const WORKFLOW_STEPS = path.join(REPO_ROOT, 'libs/scenario-runs/src/cucumber-github/workflows.ts')
// 試しのシナリオの片付けが接続する
const GITHUB_MCP_SERVER = path.join(REPO_ROOT, 'libs/scenario-runs/tests/fixtures/github-mcp-server.mjs')
const REPOSITORY = 'pecotcraft/pecot-sandbox'
const RUN_ID = 501
const JOB_ID = 601
const OTHER_STEP_LINE = 'Fetching the repository'

interface RunState {
  readonly log: string
  isLogMissing: boolean
}

const states = new WeakMap<FeatureRunWorld, RunState>()

function stateOf(world: FeatureRunWorld): RunState {
  const state = states.get(world)
  if (state === undefined) throw new Error('先に、失敗する pecot-board-sync.yml の状態を用意してください')
  return state
}

function installGithub(world: FeatureRunWorld): void {
  const { log, isLogMissing } = stateOf(world)
  const jobs = {
    jobs: [{
      id: JOB_ID,
      name: 'sync',
      conclusion: 'failure',
      steps: [
        { name: 'Checkout', conclusion: 'success', started_at: '2026-12-28T16:17:20Z', completed_at: '2026-12-28T16:17:22Z' },
        { name: 'Sync the board', conclusion: 'failure', started_at: '2026-12-28T16:17:30Z', completed_at: '2026-12-28T16:17:39Z' },
      ],
    }],
  }
  const api = `repos/${REPOSITORY}/actions`
  installFakeResponses(world.fakeBin, 'gh', [
    {
      pattern: `"api -X GET ${api}/workflows/pecot-board-sync.yml/runs "*`,
      // 題の接頭辞は、試しのシナリオが実行ごとに決める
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

Given('シナリオに、`pecot-board-sync.yml` の実行の結論が success になることを確認する step がある', function (this: FeatureRunWorld) {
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

Given('テスト環境のリポの `pecot-board-sync.yml` が、`sync` の job の `Sync the board` の step で失敗する状態になっている', function (this: FeatureRunWorld) {
  failingRun(this, 'Process completed with exit code 1.')
})

Given('`Sync the board` の step が「{}」を出力する', function (this: FeatureRunWorld, message: string) {
  failingRun(this, message)
})

Given('GitHub が、`pecot-board-sync.yml` の実行の job のログの取得に 404 を返す', function (this: FeatureRunWorld) {
  stateOf(this).isLogMissing = true
})

// doc string の target と同じ test-features.mjs を、シナリオを試しのものに替えて実行する
When('開発者が次のコマンドで、実行の結論を確認するシナリオを実行する', function (this: FeatureRunWorld, command: string) {
  if (command.trim() !== COMMAND) throw new Error(`${COMMAND} ではありません: ${command}`)
  installGit(this, [
    { pattern: '\'branch --show-current\'', body: 'echo feat/run-logs/1' },
    { pattern: `"clone --quiet https://github.com/${REPOSITORY}.git "*`, body: 'mkdir -p "$4"' },
    { pattern: '"-C "*" config "*', body: ':' },
  ])
  installGithub(this)
  const run = runCommand(this, 'node libs/scenario-runs/bin/test-features.mjs --features "$FIXTURE"', REPO_ROOT, {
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

Then('失敗した job の名前 `{word}` と、step の名前 `{}` が出力される', function (this: FeatureRunWorld, job: string, step: string) {
  expectOutput(this, `${job} の job の「${step}」の step`)
})

Then('`Sync the board` の step のログの「{}」が出力される', function (this: FeatureRunWorld, message: string) {
  expectOutput(this, message)
  if (this.output.includes(OTHER_STEP_LINE)) throw new Error(`失敗していない step のログが出力されています:\n${this.output}`)
})

Then('実行の結論の failure が出力される', function (this: FeatureRunWorld) {
  expectOutput(this, 'pecot-board-sync.yml の実行に、success で終わったものがありません')
  expectOutput(this, '(issues, completed, failure)')
})

Then('ログを取得できない理由として「{}」が出力される', function (this: FeatureRunWorld, reason: string) {
  expectOutput(this, reason)
})
