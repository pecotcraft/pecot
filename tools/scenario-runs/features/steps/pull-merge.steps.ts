import { Given, Then, When } from '@cucumber/cucumber'

import { githubRequests } from '../../src/infra/github-requests.js'
import { mergePull } from '../../src/infra/pull-merge.js'
import { fakeMerges, FIRST_PULL, MERGE_REPOSITORY, MERGE_TITLE, MERGE_WORKFLOW } from '../../tests/_helpers/fake-merges.js'
import type { FakeMerges, MergePlan } from '../../tests/_helpers/fake-merges.js'
import { runStep, stateOf } from './sandbox-write.steps.js'
import type { FeatureRunWorld } from './world.js'

const SUCCEEDED: MergePlan = { queuedAfter: 1, mergedAfter: 2, runsAfter: { pull_request: 0 } }
const SECOND_PULL = FIRST_PULL + 1
const QUEUED_AT = '2027-01-01T00:01:00Z'
// マージの操作からの分。上限の 15 分と 5 分を 1 分超える
const LATE_MERGE = 16
const LATE_RUN = 6

interface MergeState {
  // 作成した順の、PR に起こること
  readonly plans: MergePlan[]
  merges?: FakeMerges
  readonly attached: string[]
  readonly logged: string[]
}

const states = new WeakMap<FeatureRunWorld, MergeState>()

function planPull(world: FeatureRunWorld, plan: MergePlan): void {
  const state = states.get(world) ?? { plans: [], attached: [], logged: [] }
  state.plans.push(plan)
  states.set(world, state)
}

function mergeStateOf(world: FeatureRunWorld): MergeState {
  const state = states.get(world)
  if (state === undefined) throw new Error('先に、PR のマージの結果を用意してください')
  return state
}

function mergesOf(world: FeatureRunWorld): FakeMerges {
  const { merges } = mergeStateOf(world)
  if (merges === undefined) throw new Error('PR をマージするシナリオを、まだ実行していません')
  return merges
}

Given('GitHub が、1 つ目の PR を 15 分以内にマージしない', function (this: FeatureRunWorld) {
  planPull(this, { ...SUCCEEDED, mergedAfter: LATE_MERGE })
})

Given('GitHub が、1 つ目の PR をマージし、5 分以内にワークフローの実行を作成しない', function (this: FeatureRunWorld) {
  planPull(this, { ...SUCCEEDED, runsAfter: { pull_request: LATE_RUN } })
})

Given('GitHub が、2 つ目の PR をマージし、ワークフローの実行を作成する', function (this: FeatureRunWorld) {
  planPull(this, SUCCEEDED)
})

Given(/^GitHub が、(?:どの PR も|1 つ目の PR を)マージしない$/u, function (this: FeatureRunWorld) {
  planPull(this, {})
})

Given('GitHub が、どの PR もマージし、ワークフローの実行を作成しない', function (this: FeatureRunWorld) {
  planPull(this, { ...SUCCEEDED, runsAfter: {} })
})

Given('GitHub が、1 つ目の PR をマージキューに追加し、マージしない', function (this: FeatureRunWorld) {
  planPull(this, { queuedAfter: 1 })
})

Given('1 つ目の PR のマージキューのチェックの実行が、完了していない', function (this: FeatureRunWorld) {
  const { plans } = mergeStateOf(this)
  plans.push({ ...plans.pop(), check: 'in_progress' }, SUCCEEDED)
})

When('開発者が、PR をマージするシナリオを実行する', async function (this: FeatureRunWorld) {
  const state = mergeStateOf(this)
  const merges = fakeMerges(state.plans)
  state.merges = merges
  stateOf(this).step = async () => {
    await mergePull({
      github: githubRequests({ run: merges.run }),
      repository: MERGE_REPOSITORY,
      workflow: MERGE_WORKFLOW,
      events: ['pull_request'],
      titlePrefix: MERGE_TITLE,
      prepare: merges.create,
      attach: (text) => {
        state.attached.push(text)
        this.attach(text, { mediaType: 'text/plain', fileName: 'マージをやり直した PR' })
      },
      log: (text) => {
        state.logged.push(text)
      },
      sleep: merges.sleep,
      now: merges.now,
    }, await merges.create())
  }
  await runStep(this)
})

Then('1 つ目の PR が、マージされずに閉じる', function (this: FeatureRunWorld) {
  const merges = mergesOf(this)
  if (merges.isMerged(FIRST_PULL) || !merges.isClosed(FIRST_PULL)) throw new Error(`1 つ目の PR が閉じていないか、マージされました: ${String(stateOf(this).error)}`)
})

Then('2 つ目の PR がマージされる', function (this: FeatureRunWorld) {
  const merges = mergesOf(this)
  if (merges.created() < 2 || !merges.isMerged(SECOND_PULL)) throw new Error(`2 つ目の PR がマージされていません: ${String(stateOf(this).error)}`)
})

Then('PR が、2 つだけ作成される', function (this: FeatureRunWorld) {
  const created = mergesOf(this).created()
  if (created !== 2) throw new Error(`PR は ${String(created)} 個作成されました`)
})

function requireText(place: string, entries: readonly string[], texts: readonly string[]): void {
  if (entries.every(entry => texts.some(text => !entry.includes(text)))) throw new Error(`${place}に「${texts.join('」と「')}」がありません: ${JSON.stringify(entries)}`)
}

Then(/^CI のログに、(1|2) つ目の PR の番号と「(.+)」が表示される$/u, function (this: FeatureRunWorld, order: string, text: string) {
  requireText('CI のログ', mergeStateOf(this).logged, [`#${String(FIRST_PULL + Number(order) - 1)}`, text])
})

Then('CI のログに、1 つ目の PR がマージキューに追加された時刻が表示される', function (this: FeatureRunWorld) {
  requireText('CI のログ', mergeStateOf(this).logged, [`#${String(FIRST_PULL)}`, QUEUED_AT])
})

Then('CI のログに、完了していないチェックの実行が表示される', function (this: FeatureRunWorld) {
  requireText('CI のログ', mergeStateOf(this).logged, ['ci.yml', 'merge_group, in_progress'])
})

Then('テストの結果に、1 つ目の PR の番号が表示される', function (this: FeatureRunWorld) {
  requireText('テストの結果', mergeStateOf(this).attached, [`#${String(FIRST_PULL)}`])
})

Then('テストの結果に、「PR がマージされていません」が表示される', function (this: FeatureRunWorld) {
  requireText('テストの結果', mergeStateOf(this).attached, ['PR がマージされていません'])
})
