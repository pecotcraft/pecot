/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World を step で書き換える */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { Evaluator, Lexer, Parser, data } from '@actions/expressions'
import type { FunctionDefinition } from '@actions/expressions/funcs/info'
import { truthy } from '@actions/expressions/result'
import { Given, Then, When, type World } from '@cucumber/cucumber'
import { parse } from 'yaml'
import { z } from 'zod'

const TEMPLATES = path.resolve(import.meta.dirname, '../../../../workflows')
const JOB = z.looseObject({ if: z.string().optional() })
const WORKFLOW = z.looseObject({
  on: z.record(z.string(), z.unknown()),
  jobs: z.record(z.string(), JOB),
})

type Workflow = z.infer<typeof WORKFLOW>

interface ConditionState {
  workflow: Workflow | undefined
  variables: Record<string, string>
  github: unknown
}

// World は scenario-runs の AssertWorld を共有するので、この step の状態は World ごとの WeakMap で持つ
const STATES = new WeakMap<World, ConditionState>()

function stateOf(world: World): ConditionState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: ConditionState = { workflow: undefined, variables: {}, github: undefined }
  STATES.set(world, created)
  return created
}

function readTemplate(name: string): Workflow {
  const file = path.join(TEMPLATES, `${name}.yml`)
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- actions/workflows/ の下のファイルだけを読む
  const text = readFileSync(file, 'utf8')
  return WORKFLOW.parse(parse(text))
}

// 前の job が成功し、run は取り消されていない場面の状態の関数
function statusFunction(name: string, isTrue: boolean): FunctionDefinition {
  return { name, minArgs: 0, maxArgs: 0, call: () => new data.BooleanData(isTrue) }
}

const STATUS_LIST = [
  statusFunction('success', true),
  statusFunction('always', true),
  statusFunction('cancelled', false),
  statusFunction('failure', false),
]
const STATUS_FUNCTIONS = new Map(STATUS_LIST.map(definition => [definition.name, definition]))

function contextOf(state: ConditionState): data.Dictionary {
  const text = JSON.stringify({ github: state.github, vars: state.variables, secrets: {} })
  const parsed: unknown = JSON.parse(text, data.reviver)
  if (!(parsed instanceof data.Dictionary)) throw new TypeError('式の文脈を辞書にできません')
  return parsed
}

function isJobRunning(state: ConditionState, job: string): boolean {
  const workflow = state.workflow
  if (workflow === undefined) throw new Error('ワークフローをまだ読んでいません')
  const condition = Object.entries(workflow.jobs).find(([name]) => name === job)?.[1].if
  if (condition === undefined) return true
  const expression = condition.trim().replace(/^\$\{\{([\s\S]*)\}\}$/, '$1')
  const tokens = new Lexer(expression).lex().tokens
  const parsed = new Parser(tokens, ['github', 'vars', 'secrets'], STATUS_LIST).parse()
  return truthy(new Evaluator(parsed, contextOf(state), STATUS_FUNCTIONS).evaluate())
}

Given('{word}.yml があり、board-sync の App の変数が設定されている', function (this: World, name: string) {
  const state = stateOf(this)
  state.workflow = readTemplate(name)
  state.variables = { PECOT_BOARD_SYNC_APP_CLIENT_ID: 'Iv23li0000000000' }
})

Given('{word}.yml がある', function (this: World, name: string) {
  stateOf(this).workflow = readTemplate(name)
})

When(/^[^、]+、(\S+) の契機で run が起こる$/, function (this: World, event: string, github: string) {
  const state = stateOf(this)
  const triggers = Object.keys(state.workflow?.on ?? {})
  if (!triggers.includes(event)) throw new Error(`ワークフローの on に ${event} が無いので、run が起こりません`)
  state.github = JSON.parse(github)
})

Then('{word} の job の if が偽になり、{word} の job は動かない', function (this: World, job: string, again: string) {
  if (job !== again) throw new Error(`job の名前が食い違います: ${job} と ${again}`)
  if (isJobRunning(stateOf(this), job)) throw new Error(`${job} の job の if が真になり、job が動きます`)
})

Then('{word} の job の if が真になり、{word} の job が動く', function (this: World, job: string, again: string) {
  if (job !== again) throw new Error(`job の名前が食い違います: ${job} と ${again}`)
  if (!isJobRunning(stateOf(this), job)) throw new Error(`${job} の job の if が偽になり、job が動きません`)
})
