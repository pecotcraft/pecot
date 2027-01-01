import { Given, Then, When } from '@cucumber/cucumber'

import { githubOpsRuns, isStackRegistered, unexpectedOperations } from '../../src/infra/github-ops-runs.js'
import { githubRequests } from '../../src/infra/github-requests.js'
import { fakeOps, OPS_REPOSITORY } from '../../tests/_helpers/fake-ops.js'
import type { FakeOps, OpsFault } from '../../tests/_helpers/fake-ops.js'
import { runStep, stateOf } from './sandbox-write.steps.js'
import type { FeatureRunWorld } from './world.js'

const OPERATION = 'stack-register'
const SERVER_ERROR = 'GitHub API error: 500'
const FIRST_RUN_URL = `https://github.com/${OPS_REPOSITORY}/actions/runs/101`

interface OpsState {
  readonly ops: FakeOps
  // テストの結果に添付された文
  readonly attached: string[]
}

const states = new WeakMap<FeatureRunWorld, OpsState>()

function opsOf(world: FeatureRunWorld): OpsState {
  const state = states.get(world)
  if (state === undefined) throw new Error('先に、スタックへの PR の登録の結果を用意してください')
  return state
}

function noWait(): Promise<void> {
  return Promise.resolve()
}

// 登録の結果を用意し、登録を起動して完了を待つシナリオの処理を組み立てる
function registerStack(world: FeatureRunWorld, faults: readonly OpsFault[]): void {
  const ops = fakeOps(new Map([[OPERATION, faults]]))
  const attached: string[] = []
  states.set(world, { ops, attached })
  stateOf(world).step = async () => {
    const runs = githubOpsRuns({
      github: githubRequests({ run: ops.run }),
      repository: OPS_REPOSITORY,
      requestId: 'cuj-1',
      since: 0,
      attach: (text) => {
        attached.push(text)
        world.attach(text, { mediaType: 'text/plain', fileName: '再実行した操作' })
      },
      boardFields: () => Promise.resolve(ops.fields()),
      describeFailure: () => '',
      sleep: noWait,
    })
    runs.start(OPERATION, { pr: 2, parent_pr: 1 }, 'main')
    const finished = await runs.finish()
    const unexpected = unexpectedOperations(finished, true)
    if (unexpected.length > 0 || finished.some(run => !isStackRegistered(run))) throw new Error(`登録が失敗しました: ${JSON.stringify(finished)}`)
  }
}

Given('スタックへの PR の登録が、1 回目は GitHub の 500 のエラーで失敗し、2 回目は成功する', function (this: FeatureRunWorld) {
  registerStack(this, [{ when: 'before', message: SERVER_ERROR }])
})

Given('スタックへの PR の登録が、3 回連続して GitHub の 500 のエラーで失敗する', function (this: FeatureRunWorld) {
  registerStack(this, Array.from({ length: 3 }, () => ({ when: 'before', message: SERVER_ERROR })))
})

Given('GitHub が、スタックへの PR の登録を完了した後に 500 のエラーを返す', function (this: FeatureRunWorld) {
  registerStack(this, [{ when: 'after', message: SERVER_ERROR }])
})

When('開発者が、PR をスタックに登録するシナリオを実行する', async function (this: FeatureRunWorld) {
  await runStep(this)
})

Then('スタックへの PR の登録が、{int} 回実行される', function (this: FeatureRunWorld, count: number) {
  const performed = opsOf(this).ops.count(OPERATION)
  if (performed !== count) throw new Error(`登録は ${String(performed)} 回実行されました: ${String(stateOf(this).error)}`)
})

Then('スタックが、1 つだけ作成される', function (this: FeatureRunWorld) {
  const stacks = opsOf(this).ops.stacks()
  if (stacks !== 1) throw new Error(`スタックは ${String(stacks)} 個作成されました`)
})

function requireAttached(world: FeatureRunWorld, text: string): void {
  const { attached } = opsOf(world)
  if (attached.every(entry => !entry.includes(text))) throw new Error(`テストの結果に「${text}」がありません: ${JSON.stringify(attached)}`)
}

Then('テストの結果に、1 回目の実行の URL が表示される', function (this: FeatureRunWorld) {
  requireAttached(this, FIRST_RUN_URL)
})

Then('テストの結果に、1 回目の実行の 500 のエラーが表示される', function (this: FeatureRunWorld) {
  requireAttached(this, SERVER_ERROR)
})
