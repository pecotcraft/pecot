/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario の一時ディレクトリ */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import type { World } from '@cucumber/cucumber'

import { isRecord, runShell, stateOf } from './mcp-release-repository.ts'
import { workflowJob } from './world.ts'

export type Values = ReadonlyMap<string, string>
export type Step = Readonly<Record<string, unknown>>

export interface JobResult {
  readonly status: 'success' | 'failure'
  readonly outputs: Values
}

export interface WorkflowRun {
  // GitHub が式に渡す値。キーは `github.ref`・`inputs.tag` などの式
  readonly context: Map<string, string>
  readonly output: string[]
  readonly failed: string[]
}

interface Job {
  readonly workflow: string
  readonly name: string
  readonly cwd: string
  readonly matrix?: Readonly<Record<string, string>>
  // `uses` の step を、結果が同じ処理に置き換える
  readonly runAction: (step: Step, cwd: string, values: Values, environment: Readonly<Record<string, string>>) => Promise<number>
}

export function createRun(): WorkflowRun {
  return { context: new Map([['github.repository', 'pecotcraft/pecot'], ['github.event.repository.private', 'false'], ['github.token', 'token']]), output: [], failed: [] }
}

// `${{ 式 }}` を、式の値に置き換える。値の無い式は、GitHub と同じく空の文字列にする
export function expand(text: string, values: Values): string {
  return text.replaceAll(/\$\{\{([^}]+)\}\}/g, (_, expression: string) => values.get(expression.trim()) ?? '')
}

// `if` のうち、npm パッケージのワークフローが使用する形だけを判定する
export function isEnabled(condition: unknown, values: Values): boolean {
  if (condition === undefined) return true
  assert.ok(typeof condition === 'string')
  const expression = condition.replace(/^\$\{\{\s*/, '').replace(/\s*\}\}$/, '')
  const compared = /^(\S+) == '([^']*)'$/.exec(expression)
  if (compared !== null) return (values.get(compared[1] ?? '') ?? '') === compared[2]
  if (/^[\w.-]+$/.test(expression)) return values.get(expression) === 'true'
  throw new Error(`判定できない if: ${expression}`)
}

function environmentOf(source: unknown, values: Values): Record<string, string> {
  return isRecord(source) ? Object.fromEntries(Object.entries(source).map(([name, value]) => [name, expand(String(value), values)])) : {}
}

function readAssignments(file: string): Record<string, string> {
  if (!existsSync(file)) return {}
  const lines = readFileSync(file, 'utf8').split('\n').filter(line => line.includes('='))
  return Object.fromEntries(lines.map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]))
}

// 起動のイベントの値を、式の値にする
export function setEvent(run: WorkflowRun, input: string): void {
  const event: unknown = JSON.parse(input)
  assert.ok(isRecord(event))
  for (const [key, value] of Object.entries(event)) {
    if (!isRecord(value)) run.context.set(`github.${key}`, String(value))
  }
  const inputs = isRecord(event['inputs']) ? event['inputs'] : {}
  for (const [key, value] of Object.entries(inputs)) run.context.set(`inputs.${key}`, String(value))
}

// job の step を、ワークフローと同じ順に、同じ環境変数で実行する
export async function runWorkflowJob(world: World, run: WorkflowRun, { workflow, name, cwd, matrix = {}, runAction }: Job): Promise<JobResult> {
  const job = workflowJob(workflow, name)
  const values = new Map([...run.context, ...Object.entries(matrix).map(([key, value]): [string, string] => [`matrix.${key}`, value])])
  const files = path.join(stateOf(world).root, `job-${name}-${String(Date.now())}`)
  mkdirSync(files, { recursive: true })
  const jobEnvironment = { ...environmentOf(job['env'], values), GITHUB_ENV: path.join(files, 'env'), RUNNER_TEMP: files }
  const steps = Array.isArray(job['steps']) ? job['steps'] : []
  for (const [index, step] of steps.entries()) {
    assert.ok(isRecord(step))
    if (!isEnabled(step['if'], values)) continue
    const outputFile = path.join(files, `output-${String(index)}`)
    const environment = { ...jobEnvironment, ...readAssignments(jobEnvironment.GITHUB_ENV), ...environmentOf(step['env'], values), GITHUB_OUTPUT: outputFile }
    const status = typeof step['run'] === 'string' ? await runScript(world, run, step['run'], cwd, environment) : await runAction(step, cwd, values, environment)
    if (typeof step['id'] === 'string') {
      const assigned = Object.entries(readAssignments(outputFile))
      for (const [key, value] of assigned) values.set(`steps.${step['id']}.outputs.${key}`, value)
    }
    if (status !== 0) {
      run.failed.push(`${name}: ${String(step['name'])}`)
      return { status: 'failure', outputs: values }
    }
  }
  return { status: 'success', outputs: values }
}

async function runScript(world: World, run: WorkflowRun, script: string, cwd: string, environment: Readonly<Record<string, string>>): Promise<number> {
  const done = await runShell(world, script, cwd, environment, ['-e'])
  run.output.push(done.output)
  return done.status
}

export function finishRun(world: World, run: WorkflowRun): void {
  const result = { status: run.failed.length === 0 ? 0 : 1, output: run.output.join('\n') }
  stateOf(world).result = result
  world.attach(`${result.output}\n失敗した step: ${run.failed.join(', ')}`, 'text/plain')
}
