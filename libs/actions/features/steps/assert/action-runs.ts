/* eslint-disable security/detect-non-literal-fs-filename -- Scenario の一時ディレクトリと actions/ の下だけを読み書きする */
// pecot の action を、ワークフローを経由せずに、指定した with で起動して確認する step
import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { After, Given, Then, When, type World } from '@cucumber/cucumber'
import { parse } from 'yaml'
import { z } from 'zod'

import { startFakeGithub } from '../../../../workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub } from '../../../../workflow-core/tests/_helpers/fake-github/server.js'
import { actionResultOf, recordActionResult } from '../../support/action-results.js'
import { setStepLog } from '../../support/step-log.js'

const ACTIONS = path.resolve(import.meta.dirname, '../../../../../actions')
const INVALID_INPUT = { 'dry-run': 'yes' }
const VALID_INPUTS = { token: 'token-of-the-workflow', pr: '21' }
const ACTION_INPUT = z.looseObject({ default: z.string().optional() })
const ACTION_FILE = z.looseObject({ inputs: z.record(z.string(), ACTION_INPUT).default({}), runs: z.looseObject({ main: z.string() }) })

interface DirectRun {
  specified: Record<string, string>
  github: FakeGithub | undefined
  cleanups: (() => void)[]
}

const RUNS = new WeakMap<World, DirectRun>()

function runOf(world: World): DirectRun {
  const found = RUNS.get(world)
  if (found !== undefined) return found
  const created: DirectRun = { specified: {}, github: undefined, cleanups: [] }
  RUNS.set(world, created)
  return created
}

After({ name: 'action の実行のテストダブルを片付ける' }, async function (this: World) {
  const run = RUNS.get(this)
  const cleanups = run?.cleanups ?? []
  for (const cleanup of cleanups) cleanup()
  await run?.github?.close()
})

function variableOf(input: string): string {
  return `INPUT_${input.replaceAll(' ', '_').toUpperCase()}`
}

Given('利用者のワークフローは、session-finish に、誤った値の入力を指定している', function (this: World) {
  runOf(this).specified = INVALID_INPUT
})

When(/^そのワークフローが、([\w-]+) を実行する$/, async function (this: World, action: string) {
  const run = runOf(this)
  const passed = Object.entries({ ...VALID_INPUTS, ...run.specified })
  const directory = path.join(ACTIONS, action)
  const source = readFileSync(path.join(directory, 'action.yml'), 'utf8')
  const file = ACTION_FILE.parse(parse(source))
  const variables = new Map<string, string | undefined>()
  for (const [name, settings] of Object.entries(file.inputs)) variables.set(variableOf(name), settings.default)
  for (const [name, value] of passed) variables.set(variableOf(name), value)
  const workspace = mkdtempSync(path.join(tmpdir(), 'pecot-action-run-'))
  // runner の checkout の代わり。action は git のリポの中で動く
  execFileSync('git', ['-C', workspace, 'init', '-q', '-b', 'main'], { stdio: 'ignore' })
  run.cleanups.push(() => {
    rmSync(workspace, { recursive: true, force: true })
  })
  run.github = await startFakeGithub([])
  const environment: Record<string, string | undefined> = {
    ...Object.fromEntries(variables),
    PATH: process.env['PATH'],
    HOME: workspace,
    GITHUB_REPOSITORY: 'owner/repo',
    GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_WORKSPACE: workspace,
    PECOT_GITHUB_API_URL: run.github.url,
  }
  const result = await new Promise<{ log: string, exitCode: number }>((resolve) => {
    execFile(process.execPath, [path.join(directory, file.runs.main)], { env: environment, cwd: workspace }, (error, stdout, stderr) => {
      resolve({ log: `${stdout}${stderr}`, exitCode: typeof error?.code === 'number' ? error.code : (error === null ? 0 : 1) })
    })
  })
  this.attach(result.log, { mediaType: 'text/plain', fileName: `${action} の action の出力` })
  recordActionResult(this, { action, ...result })
  setStepLog(this, result.log)
})

Then('github-ops の step は失敗する', function (this: World) {
  requireFailed(this, 'github-ops')
})

/**
action を直接起動した結果が、失敗であることを確認する
*/
export function requireFailed(world: World, action: string): void {
  const { exitCode, log } = actionResultOf(world, action)
  if (exitCode === 0) throw new Error(`${action} の action が終了コード 0 で終了し、step が成功します: ${log}`)
}

Then('GitHub は、要求を受信しない', function (this: World) {
  const { github } = runOf(this)
  if (github === undefined) throw new Error('action をまだ起動していません')
  const requests = github.requests()
  if (requests.length > 0) throw new Error(`GitHub が、action から要求を受信しています: ${JSON.stringify(requests)}`)
})
