// GitHub が変更の要求に一時的なエラーを返しても、変更を重複させないことを確認する step
import { Given, Then, When, type World } from '@cucumber/cucumber'

import { fieldRules, parentStack, stackRules, VIEW_FIELDS, viewRules } from '../../support/completed-changes.js'
import type { CreatedNames, StackScenario } from '../../support/completed-changes.js'
import { dispatchEvent } from '../../support/events.js'
import { PARENT_PULL_REQUEST, PULL_REQUEST } from '../../support/repository-responses.js'
import { reviewScenarioOf } from '../../support/review.js'
import { requireWorkflowFailure, runOnEvent, stateOf } from './workflow-runs.js'

const BOARD = 3
const LIST_MISSING = '自動レビューが指摘の一覧を投稿せずに終了しました'

const STACKS = new WeakMap<World, StackScenario>()
const CREATED = new WeakMap<World, CreatedNames>()

function stacksOf(world: World): StackScenario {
  const found = STACKS.get(world)
  if (found === undefined) throw new Error('親の PR と子の PR を、まだ用意していません')
  return found
}

function createdIn(world: World): CreatedNames {
  const created: CreatedNames = []
  CREATED.set(world, created)
  return created
}

function requireCreatedOnce(world: World, name: string): void {
  const created = CREATED.get(world) ?? []
  if (created.length !== 1 || created[0] !== name) throw new Error(`ボードに作成されたものが、「${name}」の 1 つだけではありません: ${created.join(' / ')}`)
}

// Given

Given('そのリポに、親の PR と、親の PR のブランチをマージ先にした子の PR がある', function (this: World) {
  STACKS.set(this, { stacks: [parentStack()], failure: 'refused' })
})

Given('そのリポに、スタックの無い親の PR と、親の PR のブランチをマージ先にした子の PR がある', function (this: World) {
  STACKS.set(this, { stacks: [], failure: 'refused' })
})

Given('GitHub が、スタックの登録の 1 回目の要求だけを、500 のエラーで拒否する', function (this: World) {
  stacksOf(this).failure = 'refused'
})

Given('GitHub が、2 つの PR のスタックを作成した後に、500 のエラーを返す', function (this: World) {
  stacksOf(this).failure = 'completed'
})

Given(/^GitHub が、ボードに(欄|ビュー)「.+」を作成した後に、500 のエラーを返す$/u, function (this: World, kind: string) {
  const created = createdIn(this)
  stateOf(this).responses.push(...kind === '欄' ? fieldRules(created) : viewRules(created))
})

Given('GitHub が、PR にコメントを投稿した後に、502 のエラーを返す', function (this: World) {
  reviewScenarioOf(this).failsAfterPosting = true
})

// When

async function operate(world: World, operation: string, parameters: unknown): Promise<void> {
  await runOnEvent(world, dispatchEvent({ operation, params: JSON.stringify(parameters) }))
}

When('スキルが、子の PR を親の PR のスタックに登録する', async function (this: World) {
  stateOf(this).responses.push(...stackRules(stacksOf(this)))
  await operate(this, 'stack-register', { pr: PULL_REQUEST, parent_pr: PARENT_PULL_REQUEST })
})

async function addField(world: World, name: string): Promise<void> {
  await operate(world, 'project-fields', { project: BOARD, changes: [{ action: 'create', name, options: [{ name: 'S' }] }] })
}

When('スキルが、ボードに欄を追加する', async function (this: World) {
  await addField(this, '優先度')
})

When('スキルが、ボードに欄「{}」を追加する', async function (this: World, name: string) {
  await addField(this, name)
})

When('スキルが、ボードにビュー「{}」を追加する', async function (this: World, name: string) {
  await operate(this, 'project-view', { project: BOARD, name, ...VIEW_FIELDS })
})

// Then

Then('子の PR が、親の PR のスタックに表示される', function (this: World) {
  const { stacks } = stacksOf(this)
  const expected = [...parentStack().pulls, PULL_REQUEST]
  if (JSON.stringify(stacks.map(stack => stack.pulls)) !== JSON.stringify([expected])) throw new Error(`親の PR のスタックの一番上に、子の PR が 1 つだけ追加されていません: ${JSON.stringify(stacks)}`)
})

Then('2 つの PR が、1 つのスタックだけに表示される', function (this: World) {
  const { stacks } = stacksOf(this)
  if (JSON.stringify(stacks.map(stack => stack.pulls)) !== JSON.stringify([[PARENT_PULL_REQUEST, PULL_REQUEST]])) throw new Error(`2 つの PR のスタックが 1 つだけではありません: ${JSON.stringify(stacks)}`)
})

Then(/^ボードに、(?:欄|ビュー)「(.+)」が 1 つだけ表示される$/u, function (this: World, name: string) {
  requireCreatedOnce(this, name)
})

Then('「自動レビューが指摘の一覧を投稿せずに終了しました」というコメントが、PR に 1 件だけ表示される', function (this: World) {
  const shown = reviewScenarioOf(this).comments.filter(({ body }) => body.includes(LIST_MISSING))
  if (shown.length !== 1) throw new Error(`レビューの停止を知らせるコメントが、1 件ではなく ${String(shown.length)} 件あります`)
})

Then('ワークフローの実行は失敗する', function (this: World) {
  requireWorkflowFailure(this)
})
