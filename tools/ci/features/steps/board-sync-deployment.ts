/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario の一時ディレクトリと、このリポの中の決まった場所 */
// deploy-board-sync.yml を、GitHub・AWS・npm のレジストリのテストダブルで実行する処理
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { parse, stringify } from 'yaml'

import { parseWorkflowFile } from '../../../../packages/pecot-actions/features/support/workflow-file.ts'
import { runWorkflow } from '../../../../packages/pecot-actions/features/support/workflow-runner.ts'
import type { ActionDouble, WorkflowRun } from '../../../../packages/pecot-actions/features/support/workflow-runner.ts'

import type { CiWorld } from './world.ts'
import { DOUBLES, list, record, REPOSITORY, text, writeExecutable, writeFile } from './world.ts'

const WORKFLOW = 'deploy-board-sync.yml'
const HANDLER = 'tools/ci/src/board-sync/handler.mjs'
const TEMPLATE = 'tools/ci/templates/board-sync/template.yaml'
const MANIFEST = 'tools/ci/package.json'
const SLUG = 'pecotcraft/pecot'
const ROLE_ARN = 'arn:aws:iam::111111111111:role/pecot-deploy-board-sync-actions'
const SUCCESS: ActionDouble = () => ({ isSuccess: true, outputs: {} })
const CURRENT_TIMEOUT = 90
// スタックに保存されている、テンプレートに既定値の無いパラメータの値
const PARAMETERS = {
  SecurityAlertsAppClientId: 'Iv1.security',
  SecurityAlertsAppInstallationId: '777',
  SchedulerAppClientId: 'Iv1.scheduler',
  SchedulerAppInstallationId: '999',
  DependabotPrsAppClientId: 'Iv1.dependabot',
  DependabotPrsAppInstallationId: '888',
  GitHubRepositoryId: '4242',
}

/**
Issue の担当者にする、リポジトリの管理者
*/
export const ADMINISTRATOR = 'repository-administrator'

/**
main かブランチの、ある時点の内容
*/
export interface Revision {
  readonly response: 'queued' | 'accepted'
  readonly timeout: number
  readonly sdk: string
}

export interface Trigger {
  readonly eventName: 'push' | 'workflow_dispatch'
  readonly branch: string
  /**
  起動したときの、ブランチの内容
  */
  readonly revision: Revision
  readonly changed: readonly string[]
}

interface Deployment {
  main: Revision
  /**
  実行したワークフローの起動の内容。古い順
  */
  readonly triggers: Trigger[]
  last: WorkflowRun | undefined
}

const deployments = new WeakMap<CiWorld, Deployment>()

export function deploymentOf(world: CiWorld): Deployment {
  const existing = deployments.get(world)
  if (existing !== undefined) return existing
  const created: Deployment = { main: { response: 'queued', timeout: CURRENT_TIMEOUT, sdk: '3.1200.0' }, triggers: [], last: undefined }
  deployments.set(world, created)
  writeState(world, { status: 'UPDATE_COMPLETE', isRejecting: false, parameters: PARAMETERS })
  return created
}

function readJson(file: string): Record<string, unknown> {
  const source = readFileSync(file, 'utf8')
  return record(JSON.parse(source))
}

function stateFile(world: CiWorld): string {
  return path.join(world.subdirectory('aws'), 'state.json')
}

function readState(world: CiWorld): Record<string, unknown> {
  return readJson(stateFile(world))
}

function writeState(world: CiWorld, state: Readonly<Record<string, unknown>>): void {
  writeFile(stateFile(world), JSON.stringify(state))
}

/**
AWS が、次の更新から、内容にかかわらず拒否するかを変更する
*/
export function setRejecting(world: CiWorld, isRejecting: boolean): void {
  deploymentOf(world)
  writeState(world, { ...readState(world), isRejecting })
}

function replaceOnce(file: string, current: string, replacement: string): void {
  const parts = readFileSync(file, 'utf8').split(current)
  assert.equal(parts.length, 2, `${file} の置き換える箇所が 1 つではない: ${current}`)
  writeFile(file, parts.join(replacement))
}

// actions/checkout と同じく、ref の内容を job のディレクトリに配置する。ref を省略すると、起動したときの内容になる
function checkOut(world: CiWorld, trigger: Trigger): ActionDouble {
  return ({ ref: reference = '' }, { workspace }) => {
    assert.ok(['', 'main', 'refs/heads/main'].includes(reference), `取得できない ref: ${reference}`)
    const { response, timeout, sdk } = reference === '' ? trigger.revision : deploymentOf(world).main
    for (const target of ['tools/ci/bin', 'tools/ci/src/board-sync', 'tools/ci/src/gh', 'tools/ci/templates/board-sync', MANIFEST, 'package.json']) {
      cpSync(path.join(REPOSITORY, target), path.join(workspace, target), { recursive: true })
    }
    replaceOnce(path.join(workspace, HANDLER), 'respond(202, "queued")', `respond(202, "${response}")`)
    replaceOnce(path.join(workspace, TEMPLATE), '\n      Timeout: 90\n', `\n      Timeout: ${String(timeout)}\n`)
    const manifest = readJson(path.join(workspace, MANIFEST))
    const names = Object.keys(record(manifest['dependencies']))
    const dependencies = Object.fromEntries(names.map(name => [name, sdk]))
    writeFile(path.join(workspace, MANIFEST), JSON.stringify({ ...manifest, dependencies }))
    return { isSuccess: true, outputs: {} }
  }
}

// 指定したロールだけを引き受けられる
const configureCredentials: ActionDouble = inputs => ({ isSuccess: inputs['role-to-assume'] === ROLE_ARN, outputs: {} })

function installDoubles(world: CiWorld): string {
  const bin = path.join(world.directory, 'deploy-bin')
  if (existsSync(bin)) return bin
  // git の checkout で実行の権限が無い環境でも、テストダブルを起動する
  for (const command of ['aws', 'pnpm']) {
    const file = path.join(DOUBLES, `board-sync/${command}.mjs`)
    writeExecutable(path.join(bin, command), `#!/bin/sh\nexec node "${file}" "$@"\n`)
    chmodSync(path.join(bin, command), 0o755)
  }
  writeExecutable(path.join(bin, 'corepack'), '#!/bin/sh\n')
  symlinkSync(path.join(DOUBLES, 'gh.mjs'), path.join(bin, 'gh'))
  return bin
}

function isMatch(pattern: string, file: string): boolean {
  return pattern.endsWith('/**') ? file.startsWith(pattern.slice(0, -2)) : file === pattern
}

// push の branches と paths は、runner のテストダブルが判定しないので、ここで判定して除く。
// 実行は 1 件ずつなので、同時実行の設定は結果に影響しない。Environment の制限は GitHub の設定で決まる
function prepareWorkflow(trigger: Trigger): { readonly isTriggered: boolean, readonly yaml: string } {
  const source = readFileSync(path.join(REPOSITORY, '.github/workflows', WORKFLOW), 'utf8')
  const workflow = record(parse(source))
  const triggers = record(workflow['on'])
  const push = record(triggers['push'])
  const branches = list(push['branches'])
  const paths = list(push['paths']).map(pattern => text(pattern))
  const isTriggered = trigger.eventName !== 'push' || (branches.includes(trigger.branch) && trigger.changed.some(file => paths.some(pattern => isMatch(pattern, file))))
  workflow['on'] = { push: {}, workflow_dispatch: {} }
  Reflect.deleteProperty(workflow, 'concurrency')
  const jobs = Object.values(record(workflow['jobs']))
  for (const job of jobs) Reflect.deleteProperty(record(job), 'environment')
  return { isTriggered, yaml: stringify(workflow) }
}

/**
ワークフローを 1 回実行する
*/
export async function runDeployment(world: CiWorld, trigger: Trigger): Promise<void> {
  const deployment = deploymentOf(world)
  const { isTriggered, yaml } = prepareWorkflow(trigger)
  assert.ok(isTriggered, `${WORKFLOW} が起動されない: ${trigger.changed.join(', ')}`)
  deployment.triggers.push(trigger)
  deployment.last = await runWorkflow({
    workflow: await parseWorkflowFile(WORKFLOW, yaml),
    repository: SLUG,
    eventName: trigger.eventName,
    actor: 'github-merge-queue[bot]',
    event: {},
    variables: { PECOT_BOARD_SYNC_DEPLOY_ROLE_ARN: ROLE_ARN, PECOT_BOARD_SYNC_DEPLOY_ASSIGNEE: ADMINISTRATOR },
    secrets: {},
    actions: new Map([
      ['actions/checkout', checkOut(world, trigger)],
      ['actions/setup-node', SUCCESS],
      ['aws-actions/configure-aws-credentials', configureCredentials],
    ]),
    bin: installDoubles(world),
    serverUrl: 'https://github.com',
    githubEnvironment: { AWS_DOUBLE: world.subdirectory('aws'), GH_DOUBLE: world.subdirectory('gh') },
    root: path.join(world.directory, `run-${String(deployment.triggers.length)}`),
    attempt: 1,
    ref: `refs/heads/${trigger.branch}`,
  })
}

/**
main の内容を変更する PR をマージする
*/
export async function merge(world: CiWorld, change: Partial<Revision>): Promise<void> {
  const deployment = deploymentOf(world)
  const files = { response: HANDLER, timeout: TEMPLATE, sdk: MANIFEST }
  const changed = Object.entries(files).filter(([name]) => Object.hasOwn(change, name)).map(([, file]) => file)
  deployment.main = { ...deployment.main, ...change }
  await runDeployment(world, { eventName: 'push', branch: 'main', revision: deployment.main, changed })
}

/**
今の main の内容を、本番に反映する
*/
export async function deployMain(world: CiWorld): Promise<void> {
  await runDeployment(world, { eventName: 'workflow_dispatch', branch: 'main', revision: deploymentOf(world).main, changed: [] })
  assert.equal(deploymentOf(world).last?.conclusion, 'success', describeRun(world))
}

/**
失敗の原因を表示するための、実行した step のログ
*/
export function describeRun(world: CiWorld): string {
  const jobs = deploymentOf(world).last?.jobs ?? []
  return jobs.flatMap(job => job.steps.map(step => `${job.id} ${step.name}: ${step.outcome}\n${step.log}`)).join('\n')
}

/**
スタックに保存されている、本番の Lambda 関数。値が同じなら、内容が変わっていない
*/
export function production(world: CiWorld): Record<string, unknown> {
  return record(readState(world)['function'])
}

export interface WebhookResult {
  readonly statusCode: unknown
  readonly response: unknown
  readonly sdkVersions: unknown
}

/**
本番のデプロイパッケージを解凍し、webhook の要求を 1 回渡す
*/
export function invokeProduction(world: CiWorld): WebhookResult {
  const { key, variables } = production(world)
  const functions = world.subdirectory('functions')
  const directory = mkdtempSync(path.join(functions, 'function-'))
  const environment = new Map(Object.entries(record(variables)).map(([name, value]) => [name, text(value)]))
  execFileSync('unzip', ['-q', path.join(world.directory, 'aws/objects', text(key)), '-d', directory])
  const output = execFileSync('node', [path.join(DOUBLES, 'board-sync/invoke-webhook.mjs'), path.join(directory, 'handler.js')], {
    encoding: 'utf8',
    env: { PATH: process.env['PATH'], ...Object.fromEntries(environment) },
  })
  const { statusCode, response, sdkVersions } = record(JSON.parse(output.trim().split('\n').at(-1) ?? ''))
  return { statusCode, response, sdkVersions }
}
