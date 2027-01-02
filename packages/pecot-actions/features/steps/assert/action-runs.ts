/* eslint-disable security/detect-non-literal-fs-filename -- Scenario の一時ディレクトリとこの package の下だけを読み書きする */
// pecot の action を、ワークフローを経由せずに、指定した with で起動して確認する step
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { After, Given, Then, When, type World } from '@cucumber/cucumber'

import { startFakeGithub } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub, ResponseRule } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { launchAction } from '../../support/action-launch.js'
import { actionResultOf, recordActionResult, requireFailed } from '../../support/action-results.js'
import { remainingRequests } from '../../../tests/_helpers/github-rules.js'
import { setServer } from '../../support/received-requests.js'
import { projectConfig } from '../../support/repository-responses.js'
import { ALERT_REPOSITORY, alertResponses, alertsOf } from '../../support/security-alerts.js'
import { alertNumbersIn } from '../../support/alert-log.js'
import { setStepLog } from '../../support/step-log.js'
import { stateOf } from './workflow-runs.js'

const TOKEN = 'token-of-the-workflow'
const INVALID_INPUT = { 'dry-run': 'yes' }
const VALID_INPUTS = { token: TOKEN, pr: '21' }
const RELEASE_LOG = '.pecot/tmp/release/preflight.log'

interface DirectRun {
  specified: Record<string, string>
  github: FakeGithub | undefined
  /**
  action を実行する作業ディレクトリ。まだ作成していなければ undefined
  */
  workspace: string | undefined
  /**
  リリースのワークフローが checkout したリポジトリ。checkout の前は undefined
  */
  checkout: { hasBoardConfig: boolean } | undefined
  cleanups: (() => void)[]
}

const RUNS = new WeakMap<World, DirectRun>()

function runOf(world: World): DirectRun {
  const found = RUNS.get(world)
  if (found !== undefined) return found
  const created: DirectRun = { specified: {}, github: undefined, workspace: undefined, checkout: { hasBoardConfig: true }, cleanups: [] }
  RUNS.set(world, created)
  return created
}

After({ name: 'action の実行のテストダブルを片付ける' }, async function (this: World) {
  const run = RUNS.get(this)
  const cleanups = run?.cleanups ?? []
  for (const cleanup of cleanups) cleanup()
  await run?.github?.close()
})

// 作業ディレクトリ。checkout の前は空になる。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- 作成先を記録する
function workspaceOf(run: DirectRun): string {
  if (run.workspace !== undefined) return run.workspace
  const workspace = mkdtempSync(path.join(tmpdir(), 'pecot-action-run-'))
  run.cleanups.push(() => {
    rmSync(workspace, { recursive: true, force: true })
  })
  run.workspace = workspace
  return workspace
}

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- 作成先を記録する
function writeInWorkspace(run: DirectRun, file: string, content: string): void {
  const target = path.join(workspaceOf(run), file)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, content)
}

async function launch(world: World, action: string, inputs: Readonly<Record<string, string>>, repository: string, responses: readonly ResponseRule[]): Promise<void> {
  const run = runOf(world)
  const { rejections, remaining } = stateOf(world)
  run.github = await startFakeGithub([...rejections, ...responses, remainingRequests(remaining)])
  setServer(world, run.github)
  const result = await launchAction({ action, inputs, repository, workspace: workspaceOf(run), githubUrl: run.github.url })
  world.attach(result.log, { mediaType: 'text/plain', fileName: `${action} の action の出力` })
  recordActionResult(world, { action, ...result })
  setStepLog(world, result.log)
}

Given('利用者のワークフローは、session-finish に、誤った値の入力を指定している', function (this: World) {
  runOf(this).specified = INVALID_INPUT
})

When(/^そのワークフローが、([\w-]+) を実行する$/, async function (this: World, action: string) {
  const run = runOf(this)
  // runner の checkout の代わり。action は git のリポの中で動く
  execFileSync('git', ['-C', workspaceOf(run), 'init', '-q', '-b', 'main'], { stdio: 'ignore' })
  await launch(this, action, { ...VALID_INPUTS, ...run.specified }, 'owner/repo', [])
})

Given('リポジトリに、ボードの設定が無い', function (this: World) {
  runOf(this).checkout = { hasBoardConfig: false }
  stateOf(this).hasBoardConfig = false
})

Given('リリースのワークフローが、リポジトリをまだ checkout していない', function (this: World) {
  runOf(this).checkout = undefined
})

Given('リリースのワークフローが、`release-check` の出力先のファイルを指定している', function (this: World) {
  runOf(this).specified = { 'log-file': RELEASE_LOG }
})

Given('出力先のファイルに、番号が {int} の code scanning の alert を出力した前の実行の結果がある', function (this: World, number: number) {
  writeInWorkspace(runOf(this), RELEASE_LOG, `error: code scanning has 1 open alert\n  #${String(number)}\n`)
})

// runner の checkout の代わり。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- 作成先を記録する
function checkOut(run: DirectRun): void {
  if (run.checkout === undefined) return
  const git = ['-C', workspaceOf(run)]
  execFileSync('git', [...git, 'init', '-q', '-b', 'main'], { stdio: 'ignore' })
  execFileSync('git', [...git, 'remote', 'add', 'origin', `https://github.com/${ALERT_REPOSITORY}.git`], { stdio: 'ignore' })
  if (!run.checkout.hasBoardConfig) return
  const { path: file, content } = projectConfig('github.com')
  writeInWorkspace(run, file, content)
}

When(/^リリースのワークフローが、(?:`release-check` を実行|残っている alert を確認)する$/u, async function (this: World) {
  checkOut(runOf(this))
  await launch(this, 'release-check', { token: TOKEN, ...runOf(this).specified }, ALERT_REPOSITORY, alertResponses(alertsOf(this)))
})

Then('`release-check` の step は失敗する', function (this: World) {
  requireFailed(this, 'release-check')
})

Then('`release-check` の step は成功する', function (this: World) {
  const { exitCode, log } = actionResultOf(this, 'release-check')
  if (exitCode !== 0) throw new Error(`release-check の action が終了コード ${String(exitCode)} で終了し、step が失敗します: ${log}`)
})

function releaseLogOf(world: World): string {
  const workspace = workspaceOf(runOf(world))
  return readFileSync(path.join(workspace, RELEASE_LOG), 'utf8')
}

Then('出力先のファイルに、code scanning の alert の番号 {int} が保存される', function (this: World, number: number) {
  const saved = releaseLogOf(this)
  if (!alertNumbersIn(saved, 'code scanning').includes(number)) throw new Error(`出力先のファイルに、code scanning の alert の番号 ${String(number)} がありません: ${saved}`)
})

Then('出力先のファイルに、前の実行の alert の番号 {int} が残らない', function (this: World, number: number) {
  const saved = releaseLogOf(this)
  if (alertNumbersIn(saved, 'code scanning').includes(number)) throw new Error(`出力先のファイルに、前の実行の alert の番号 ${String(number)} が残っています: ${saved}`)
})

Then('GitHub は、要求を受信しない', function (this: World) {
  const { github } = runOf(this)
  if (github === undefined) throw new Error('action をまだ起動していません')
  const requests = github.requests()
  if (requests.length > 0) throw new Error(`GitHub が、action から要求を受信しています: ${JSON.stringify(requests)}`)
})
