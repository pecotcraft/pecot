/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリだけ */
// ci.yml の、テストスイートの一覧を作成する job と、テストの job を、ワークフローの記載のとおりに実行する
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { evaluateText, isConditionMet } from '../../../../packages/pecot-actions/features/support/expression.ts'
import type { Contexts } from '../../../../packages/pecot-actions/features/support/expression.ts'
import type { CiWorld } from './world.ts'
import { list, record, REPOSITORY, text, workflowJob, workflowStep, writeFile } from './world.ts'

const WORKFLOW = 'ci.yml'
const TEST_JOBS = ['tests', 'system-tests', 'system-tests-aws']
// 実行するテストを決める変数
const SELECTION = new Set(['PECOT_TEST_LEVELS', 'PECOT_ADDED_TESTS', 'PECOT_TEST_FEATURES_SCENARIOS'])

interface CiRun {
  readonly event: 'pull_request' | 'merge_group'
  readonly base: string
  readonly head: string
  /**
  マージキューで特定した、PR の CI が使用した main の commit。特定できなければ空
  */
  readonly prMain: string
  readonly cwd: string
}

function fill(value: unknown, contexts: Contexts): string {
  return String(value).replaceAll(/\$\{\{ (.+?) \}\}/g, (_, expression: string) => evaluateText(expression, contexts, 'success'))
}

function fillAll(values: unknown, contexts: Contexts): Record<string, string> {
  return Object.fromEntries(Object.entries(record(values)).map(([name, value]) => [name, fill(value, contexts)]))
}

// run の step を実行し、GITHUB_OUTPUT に出力した値を返す
function runStep(world: CiWorld, run: CiRun, name: string, contexts: Contexts): Record<string, string> {
  const step = workflowStep(WORKFLOW, 'lanes', name)
  const script = path.join(world.directory, 'step.sh')
  const output = path.join(world.directory, 'step-output')
  writeFile(script, text(step['run']).replaceAll('tools/ci/bin/', () => `${REPOSITORY}/tools/ci/bin/`))
  writeFile(output, '')
  const { status, stderr } = world.run('bash', ['-e', script], run.cwd, {
    ...fillAll(workflowJob(WORKFLOW, 'lanes')['env'], contexts),
    ...fillAll(step['env'], contexts),
    GITHUB_OUTPUT: output,
  })
  if (status !== 0) throw new Error(`${name} が失敗した: ${stderr}`)
  return Object.fromEntries(readFileSync(output, 'utf8').split('\n').filter(line => line !== '').map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]))
}

function contextsOf(run: CiRun): Contexts {
  const repository = 'pecotcraft/pecot'
  const event = run.event === 'pull_request'
    ? { pull_request: { head: { repo: { full_name: repository } } } }
    : { merge_group: { base_sha: run.base, head_sha: run.head } }
  return { github: { event_name: run.event, repository, event } }
}

function lanesOutputs(world: CiWorld, run: CiRun): Record<string, string> {
  const contexts = contextsOf(run)
  const steps: Record<string, unknown> = {
    shas: { outputs: { base: run.base, head: run.head, noPreviousBuild: '' } },
    prbase: { outputs: { pr_main: run.prMain } },
  }
  const names = { list: 'List test lanes', split: 'Split test lanes' }
  for (const [id, name] of Object.entries(names)) {
    Object.assign(steps, { [id]: { outputs: runStep(world, run, name, { ...contexts, steps }) } })
  }
  return fillAll(workflowJob(WORKFLOW, 'lanes')['outputs'], { ...contexts, steps })
}

interface TestJob {
  /**
  ci.yml の job の ID
  */
  readonly id: string
  readonly job: Record<string, unknown>
  readonly matrix: Record<string, unknown>
}

// if の条件に合う job を、matrix の要素ごとに 1 つ作成する
function testJobs(contexts: Contexts): TestJob[] {
  return TEST_JOBS.flatMap((id) => {
    const job = workflowJob(WORKFLOW, id)
    if (!isConditionMet(text(job['if']), contexts, 'success')) return []
    const { include } = record(record(job['strategy'])['matrix'])
    const entries: unknown = JSON.parse(fill(text(include).replace(/^\$\{\{ (.+) \}\}$/, '$${{ toJSON($1) }}'), contexts))
    return list(entries).map(matrix => ({ id, job, matrix: record(matrix) }))
  })
}

/**
テストスイートの一覧を作成し、作成された job のテストを順に実行する
*/
export function runCiTests(world: CiWorld, run: CiRun): void {
  const contexts = { ...contextsOf(run), needs: { lanes: { outputs: lanesOutputs(world, run) } } }
  for (const { job, matrix } of testJobs(contexts)) {
    const environment = Object.entries(record(job['env'])).filter(([variable]) => SELECTION.has(variable))
    const { status } = world.run('bash', [path.join(REPOSITORY, 'tools/ci/bin/run-affected-tests.sh')], run.cwd, {
      ...fillAll(Object.fromEntries(environment), { ...contexts, matrix }),
      PECOT_NX_CI: '1',
      PECOT_NX_LANE: text(matrix['lane']),
      PRE_COMMIT_TO_REF: run.head,
    })
    if (status !== 0) return
  }
}

interface FinishedRun {
  readonly jobs: readonly { readonly name: string, readonly conclusion: string }[]
  /**
  ci-result の job が、結果を集計する step に渡す環境変数
  */
  readonly environment: Record<string, string>
}

const finishedRuns = new WeakMap<CiWorld, FinishedRun>()

/**
failAddedTests が作成した CI の結果
*/
export function finishedRun(world: CiWorld): FinishedRun | undefined {
  return finishedRuns.get(world)
}

/**
追加したシステム統合テストの job がすべて失敗した CI の結果を、ワークフローの記載から作成する
*/
export function failAddedTests(world: CiWorld, run: CiRun): void {
  const contexts = contextsOf(run)
  const outputs = lanesOutputs(world, run)
  const needed = list(workflowJob(WORKFLOW, 'ci-result')['needs']).map(id => text(id))
  const created = testJobs({ ...contexts, needs: { lanes: { outputs } } }).map(({ id, job, matrix }) => ({
    id,
    name: fill(job['name'], { ...contexts, matrix }),
    result: matrix['levels'] === 'only-system-integration' ? 'failure' : 'success',
  }))
  const resultOf = (id: string): string => {
    if (!TEST_JOBS.includes(id)) return 'success'
    const results = created.filter(job => job.id === id).map(job => job.result)
    if (results.length === 0) return 'skipped'
    return results.includes('failure') ? 'failure' : 'success'
  }
  const needs = Object.fromEntries(needed.map(id => [id, { result: resultOf(id), outputs: id === 'lanes' ? outputs : {} }]))
  const { env } = workflowStep(WORKFLOW, 'ci-result', 'Require checks to succeed')
  finishedRuns.set(world, {
    // ci-result が待たない job は、集計のときに実行中なので、結論が空になる
    jobs: created.map(({ id, name, result }) => ({ name, conclusion: needed.includes(id) ? result : '' })),
    environment: fillAll(env, { github: { ...record(contexts['github']), token: '' }, needs }),
  })
}
