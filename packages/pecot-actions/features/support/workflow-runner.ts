/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは実行ごとの一時ディレクトリとこの package の下だけ */
// GitHub Actions の runner のテストダブル。ワークフローの job と step を、GitHub へ接続せずに実行する。
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { parse } from 'yaml'
import { z } from 'zod'

import { ConcurrencyGroups } from './concurrency-groups.js'
import { isConditionMet, evaluateText } from './expression.js'
import type { Contexts, JobStatus } from './expression.js'
import type { WorkflowFile, WorkflowJob, WorkflowStep, WorkflowValue } from './workflow-file.js'

const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../../../..')
// 5.0.0 のリリースまで、配布するワークフローは前のパス（actions/<処理>）を指定する
const PECOT_ACTION = /^(?:pecotcraft\/pecot\/(?:packages\/pecot-)?|\.\/packages\/pecot-)actions\/([\w-]+)(?:@|$)/u
const ACTION_INPUT = z.looseObject({ default: z.string().optional() })
const ACTION_FILE = z.looseObject({
  inputs: z.record(z.string(), ACTION_INPUT).default({}),
  runs: z.looseObject({ main: z.string() }),
})

// timeout-minutes を指定しない job の上限
const DEFAULT_TIMEOUT_MINUTES = 360

export const GITHUB_TOKEN = 'github-token-of-the-run'

type Values = Readonly<Record<string, string>>

/**
pecot の action でない action のテストダブル。渡された with と環境変数を受け、step の結果と outputs を返す
*/
export type ActionDouble = (inputs: Values, directories: RunDirectories, environment: Values) => ActionResult | Promise<ActionResult>

export interface ActionResult {
  readonly isSuccess: boolean
  readonly outputs: Values
  /**
  action の実行にかかった時間（分）。job の timeout-minutes に達すると、step は取り消しになる
  */
  readonly minutes?: number
  /**
  job の終了時に実行する処理。runner は、with の式を評価し直して渡す
  */
  readonly atJobEnd?: (inputs: Values) => Promise<void>
}

export interface RunDirectories {
  readonly workspace: string
  readonly temporary: string
}

export interface StepRun {
  readonly name: string
  /**
  continue-on-error を適用する前の結果
  */
  readonly outcome: JobStatus
  readonly conclusion: JobStatus
  readonly outputs: Values
  /**
  uses の step に渡された with
  */
  readonly inputs: Values
  readonly log: string
}

export interface JobRun {
  readonly id: string
  readonly result: JobStatus
  readonly steps: readonly StepRun[]
}

export interface WorkflowRun {
  readonly conclusion: JobStatus
  readonly jobs: readonly JobRun[]
}

export interface RunRequest {
  readonly workflow: WorkflowFile
  readonly repository: string
  readonly eventName: string
  readonly actor: string
  /**
  イベントの payload
  */
  readonly event: Readonly<Record<string, unknown>>
  readonly variables: Values
  readonly secrets: Values
  readonly actions: ReadonlyMap<string, ActionDouble>
  /**
  PATH の先頭に置く、gh・jq・git のテストダブルのディレクトリ
  */
  readonly bin: string
  /**
  リポジトリのある GitHub の URL
  */
  readonly serverUrl: string
  /**
  GitHub への要求を、テストダブルに届ける環境変数
  */
  readonly githubEnvironment: Values
  /**
  同時に実行するワークフローが共有する、concurrency の group。指定しなければ、ほかの実行と共有しない
  */
  readonly groups?: ConcurrencyGroups
  /**
  作業ディレクトリと RUNNER_TEMP を作成するディレクトリ
  */
  readonly root: string
  /**
  job の実行の回数。最初の実行は 1
  */
  readonly attempt: number
  /**
  イベントが起動した ref。指定しなければ main
  */
  readonly ref?: string
}

interface Outcome extends ActionResult {
  readonly inputs: Values
  readonly log: string
  /**
  GITHUB_ENV と GITHUB_PATH に書き込まれた、後の step の環境変数と PATH の先頭のディレクトリ
  */
  readonly exported?: { readonly variables: Values, readonly paths: readonly string[] }
}

interface JobScope {
  readonly request: RunRequest
  readonly contexts: Contexts
  readonly status: JobStatus
  readonly environment: Values
  readonly directories: RunDirectories
}

function resolveValue(value: WorkflowValue, contexts: Contexts, status: JobStatus): string {
  return 'expression' in value ? evaluateText(value.expression, contexts, status) : value.text
}

function resolveValues(values: ReadonlyMap<string, WorkflowValue>, contexts: Contexts, status: JobStatus): Values {
  return Object.fromEntries([...values].map(([name, value]) => [name, resolveValue(value, contexts, status)]))
}

function isTriggered(request: RunRequest): boolean {
  const { triggers } = request.workflow
  if (!triggers.has(request.eventName)) return false
  const types = triggers.get(request.eventName)
  if (types === undefined) {
    // push の branches と paths は、呼び出し元が判定する
    if (!['push', 'workflow_dispatch'].includes(request.eventName)) throw new Error(`runner のテストダブルは、types の無い ${request.eventName} の契機に対応していません`)
    return true
  }
  return types.includes(String(request.event['action']))
}

function githubContext(request: RunRequest): Readonly<Record<string, unknown>> {
  return {
    actor: request.actor,
    event: request.event,
    event_name: request.eventName,
    ref: request.ref ?? 'refs/heads/main',
    repository: request.repository,
    repository_owner: request.repository.split('/', 1)[0],
    run_attempt: String(request.attempt),
    run_id: '1',
    server_url: request.serverUrl,
    token: GITHUB_TOKEN,
  }
}

function inputsContext(request: RunRequest): Values {
  if (request.eventName !== 'workflow_dispatch') return {}
  const given = z.record(z.string(), z.string()).parse(request.event['inputs'] ?? {})
  const unknown = Object.keys(given).filter(name => !request.workflow.inputDefaults.has(name))
  if (unknown.length > 0) throw new Error(`workflow_dispatch に無い input です: ${unknown.join(', ')}`)
  return { ...Object.fromEntries(request.workflow.inputDefaults), ...given }
}

function runnerEnvironment(request: RunRequest, directories: RunDirectories, paths: readonly string[]): Values {
  return {
    CI: 'true',
    GITHUB_ACTIONS: 'true',
    GITHUB_ACTOR: request.actor,
    GITHUB_EVENT_NAME: request.eventName,
    GITHUB_REPOSITORY: request.repository,
    GITHUB_RUN_ATTEMPT: String(request.attempt),
    GITHUB_RUN_ID: '1',
    GITHUB_SERVER_URL: request.serverUrl,
    GITHUB_WORKSPACE: directories.workspace,
    HOME: directories.temporary,
    PATH: [...paths, request.bin, process.env['PATH'] ?? ''].join(path.delimiter),
    RUNNER_TEMP: directories.temporary,
    ...request.githubEnvironment,
  }
}

// GITHUB_OUTPUT と GITHUB_ENV の行。1 行の `名前=値` と、複数行の `名前<<区切り` の 2 つの形がある
function readOutputs(file: string): Values {
  const lines = readFileSync(file, 'utf8').split('\n')
  const outputs = new Map<string, string>()
  while (lines.length > 0) {
    const line = lines.shift() ?? ''
    const multiline = /^([^=<]+)<<(.+)$/u.exec(line)
    if (multiline !== null) {
      const end = lines.indexOf(multiline[2] ?? '')
      if (end === -1) throw new Error(`GITHUB_OUTPUT の ${multiline[1] ?? ''} の値が閉じていません`)
      outputs.set(multiline[1] ?? '', lines.splice(0, end + 1).slice(0, -1).join('\n'))
      continue
    }
    const at = line.indexOf('=')
    if (at > 0) outputs.set(line.slice(0, at), line.slice(at + 1))
  }
  return Object.fromEntries(outputs)
}

async function runProcess(command: string, arguments_: readonly string[], scope: JobScope, environment: Values): Promise<Omit<Outcome, 'inputs'>> {
  const directory = mkdtempSync(path.join(scope.directories.temporary, 'step-'))
  const [output, summary, variables, paths] = ['output', 'summary', 'env', 'path'].map(name => path.join(directory, name))
  if (output === undefined || summary === undefined || variables === undefined || paths === undefined) throw new Error('step のファイルを作成できません')
  for (const file of [output, summary, variables, paths]) writeFileSync(file, '')
  const childEnvironment = { ...scope.environment, ...environment, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary, GITHUB_ENV: variables, GITHUB_PATH: paths }
  return await new Promise((resolve) => {
    execFile(command, arguments_, { cwd: scope.directories.workspace, env: childEnvironment }, (error, stdout, stderr) => {
      const exported = { variables: readOutputs(variables), paths: readFileSync(paths, 'utf8').split('\n').filter(line => line !== '').toReversed() }
      resolve({ isSuccess: error === null, outputs: readOutputs(output), log: `${stdout}${stderr}`, exported })
    })
  })
}

async function runScript(script: string, scope: JobScope, environment: Values): Promise<Outcome> {
  const file = path.join(mkdtempSync(path.join(scope.directories.temporary, 'script-')), 'run.sh')
  writeFileSync(file, script)
  // shell を指定しない run は、Linux の runner が `bash -e {0}` で実行する
  return { ...await runProcess('bash', ['-e', file], scope, environment), inputs: {} }
}

function inputVariable(input: string): string {
  return `INPUT_${input.replaceAll(' ', '_').toUpperCase()}`
}

async function runPecotAction(name: string, inputs: Values, scope: JobScope, environment: Values): Promise<Outcome> {
  const directory = path.join(REPOSITORY_ROOT, 'packages/pecot-actions', name)
  const source = readFileSync(path.join(directory, 'action.yml'), 'utf8')
  const action = ACTION_FILE.parse(parse(source))
  const unknown = Object.keys(inputs).filter(input => !Object.hasOwn(action.inputs, input))
  const given = new Map(Object.entries(inputs))
  const variables = new Map<string, string>()
  // GitHub の runner は、action.yml に無い input も環境変数で渡し、警告を出す
  for (const [input, value] of given) variables.set(inputVariable(input), value)
  for (const [input, settings] of Object.entries(action.inputs)) {
    const value = given.get(input) ?? settings.default
    if (value !== undefined) variables.set(inputVariable(input), value)
  }
  const run = await runProcess(process.execPath, [path.join(directory, action.runs.main)], scope, { ...environment, ...Object.fromEntries(variables) })
  const valid = Object.keys(action.inputs).map(input => `'${input}'`).join(', ')
  const warning = unknown.length === 0 ? '' : `##[warning]Unexpected input(s) ${unknown.map(input => `'${input}'`).join(', ')}, valid inputs are [${valid}]\n`
  return { ...run, log: `${warning}${run.log}`, inputs }
}

async function runStep(step: WorkflowStep, scope: JobScope): Promise<Outcome> {
  const environment = resolveValues(step.env, scope.contexts, scope.status)
  if (step.run !== undefined) return await runScript(step.run, scope, environment)
  const uses = step.uses ?? ''
  const inputs = resolveValues(step.with, scope.contexts, scope.status)
  const pecotAction = PECOT_ACTION.exec(uses)?.[1]
  if (pecotAction !== undefined) return await runPecotAction(pecotAction, inputs, scope, environment)
  const double = scope.request.actions.get(uses.split('@', 1)[0] ?? '')
  if (double === undefined) throw new Error(`テストダブルの無い action です: ${uses}`)
  return { ...await double(inputs, scope.directories, { ...scope.environment, ...environment }), inputs, log: '' }
}

function conclusionOf(step: WorkflowStep, outcome: JobStatus): JobStatus {
  return outcome === 'failure' && step.continuesOnError ? 'success' : outcome
}

function stepsContext(steps: readonly WorkflowStep[], runs: readonly StepRun[]): Contexts {
  const entries = new Map<string, unknown>()
  for (const [index, { outcome, conclusion, outputs }] of runs.entries()) entries.set(steps.at(index)?.id ?? '', { outcome, conclusion, outputs })
  return Object.fromEntries(entries)
}

function createDirectories(root: string, job: string): RunDirectories {
  const directories = { workspace: path.join(root, job, 'workspace'), temporary: path.join(root, job, 'temporary') }
  mkdirSync(directories.workspace, { recursive: true })
  mkdirSync(directories.temporary, { recursive: true })
  return directories
}

async function runJob(job: WorkflowJob, request: RunRequest, contexts: Contexts): Promise<JobRun> {
  const directories = createDirectories(request.root, job.id)
  let environment = resolveValues(job.env, contexts, 'success')
  let paths: readonly string[] = []
  const runs: StepRun[] = []
  const endings: { readonly step: WorkflowStep, readonly atJobEnd: NonNullable<ActionResult['atJobEnd']> }[] = []
  const timeout = job.timeoutMinutes === undefined ? DEFAULT_TIMEOUT_MINUTES : Number(resolveValue(job.timeoutMinutes, contexts, 'success'))
  let elapsed = 0
  let status: JobStatus = 'success'
  const scopeOf = (): JobScope => ({
    request,
    contexts: { ...contexts, env: environment, job: { status }, steps: stepsContext(job.steps, runs) },
    status,
    environment: { ...runnerEnvironment(request, directories, paths), ...environment },
    directories,
  })
  for (const step of job.steps) {
    const scope = scopeOf()
    if (!isConditionMet(step.condition, scope.contexts, status)) {
      runs.push({ name: step.name, outcome: 'skipped', conclusion: 'skipped', outputs: {}, inputs: {}, log: '' })
      continue
    }
    const { isSuccess, outputs, inputs, log, minutes = 0, exported, atJobEnd } = await runStep(step, scope)
    environment = { ...environment, ...exported?.variables }
    paths = [...exported?.paths ?? [], ...paths]
    if (atJobEnd !== undefined) endings.unshift({ step, atJobEnd })
    elapsed += minutes
    const isTimedOut = status !== 'cancelled' && elapsed >= timeout
    const outcome = isTimedOut ? 'cancelled' : (isSuccess ? 'success' : 'failure')
    const conclusion = conclusionOf(step, outcome)
    runs.push({ name: step.name, outcome, conclusion, outputs, inputs, log })
    // 取り消しの後の step が失敗しても、job は取り消しのままになる
    if (status !== 'cancelled' && conclusion !== 'success') status = conclusion
  }
  for (const { step, atJobEnd } of endings) await atJobEnd(resolveValues(step.with, scopeOf().contexts, status))
  return { id: job.id, result: status, steps: runs }
}

async function runInGroup(job: WorkflowJob, request: RunRequest, contexts: Contexts, groups: ConcurrencyGroups): Promise<JobRun> {
  if (job.concurrency === undefined) return await runJob(job, request, contexts)
  const { group } = job.concurrency
  const name = 'expression' in group ? evaluateText(group.expression, contexts, 'success') : group.text
  if (!await groups.enter(name, job.concurrency)) return { id: job.id, result: 'cancelled', steps: [] }
  try {
    return await runJob(job, request, contexts)
  }
  finally {
    groups.leave(name)
  }
}

function runConclusion(jobs: readonly JobRun[]): JobStatus {
  if (jobs.some(job => job.result === 'failure')) return 'failure'
  if (jobs.some(job => job.result === 'cancelled')) return 'cancelled'
  return jobs.every(job => job.result === 'skipped') ? 'skipped' : 'success'
}

/**
イベントでワークフローを実行する。契機に当たらないイベントでは undefined を返す
*/
export async function runWorkflow(request: RunRequest): Promise<WorkflowRun | undefined> {
  if (!isTriggered(request)) return undefined
  const contexts = { github: githubContext(request), inputs: inputsContext(request), vars: request.variables, secrets: request.secrets }
  const groups = request.groups ?? new ConcurrencyGroups()
  const finished = new Map<string, JobRun>()
  const pending = [...request.workflow.jobs]
  while (pending.length > 0) {
    const index = pending.findIndex(job => job.needs.every(need => finished.has(need)))
    const [job] = index === -1 ? [] : pending.splice(index, 1)
    if (job === undefined) throw new Error('needs が循環しているか、無い job を指しています')
    const needs = Object.fromEntries(job.needs.map(need => [need, { result: finished.get(need)?.result, outputs: {} }]))
    // job の success() は、needs の job がすべて成功したときだけ真になる。飛ばされた job があると偽になる
    const results = job.needs.map(need => finished.get(need)?.result)
    const status = results.every(result => result === 'success') ? 'success' : (results.includes('failure') ? 'failure' : 'skipped')
    const isRunning = isConditionMet(job.condition, { ...contexts, needs }, status)
    finished.set(job.id, isRunning ? await runInGroup(job, request, { ...contexts, needs }, groups) : { id: job.id, result: 'skipped', steps: [] })
  }
  const jobs = [...finished].map(([, job]) => job)
  return { conclusion: runConclusion(jobs), jobs }
}
