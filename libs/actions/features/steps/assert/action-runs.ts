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

const ACTIONS = path.resolve(import.meta.dirname, '../../../../../actions')
const INPUTS = z.record(z.string(), z.string())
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

Given(/^利用者の作成したワークフローが、[\w-]+ の action に `(.+)` を指定している$/, function (this: World, line: string) {
  runOf(this).specified = INPUTS.parse(parse(line))
})

When(/^そのワークフローの ([\w-]+) の action の step が、次の with で実行される$/, async function (this: World, action: string, given: string) {
  const run = runOf(this)
  const inputs = INPUTS.parse(JSON.parse(given))
  const passed = new Map(Object.entries(inputs))
  const missing = Object.entries(run.specified).filter(([name, value]) => passed.get(name) !== value).map(([name]) => name)
  if (missing.length > 0) throw new Error(`with に、ワークフローの指定した input がありません: ${missing.join(', ')}`)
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
})

Then('{word} の action の step が失敗する', function (this: World, action: string) {
  const { exitCode, log } = actionResultOf(this, action)
  if (exitCode === 0) throw new Error(`${action} の action が終了コード 0 で終了し、step が成功します: ${log}`)
})

Then(/^([\w-]+) の action のログに、`(.+)` の行が出力される$/, function (this: World, action: string, line: string) {
  const { log } = actionResultOf(this, action)
  if (!log.split('\n').includes(line)) throw new Error(`${action} の action のログに、${line} の行がありません: ${log}`)
})

Then(/^([\w-]+) の action のログに、`(.+)` で始まる行と、`(.+)` が出力される$/, function (this: World, action: string, start: string, text: string) {
  const { log } = actionResultOf(this, action)
  if (log.split('\n').every(line => !line.startsWith(start))) throw new Error(`${action} の action のログに、${start} で始まる行がありません: ${log}`)
  if (!log.includes(text)) throw new Error(`${action} の action のログに、${text} がありません: ${log}`)
})

Then('GitHub は、{word} の action から要求を受けない', function (this: World, action: string) {
  actionResultOf(this, action)
  const requests = runOf(this).github?.requests() ?? []
  if (requests.length > 0) throw new Error(`GitHub が、${action} の action から要求を受けています: ${JSON.stringify(requests)}`)
})
