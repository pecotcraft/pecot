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
const INPUT = z.union([z.string(), z.number(), z.boolean()])
const INPUTS = z.record(z.string(), INPUT)
const STEP = z.looseObject({ id: z.string().optional(), if: z.string().optional(), with: INPUTS.optional() })
const JOB = z.looseObject({ if: z.string().optional(), steps: z.array(STEP).optional() })
const APP_TOKEN_STEP = 'app-token'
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
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- cli/workflows/ の下のファイルだけを読む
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

function isTrue(state: ConditionState, condition: string | undefined): boolean {
  if (condition === undefined) return true
  const expression = condition.trim().replace(/^\$\{\{([\s\S]*)\}\}$/, '$1')
  const tokens = new Lexer(expression).lex().tokens
  const parsed = new Parser(tokens, ['github', 'vars', 'secrets'], STATUS_LIST).parse()
  return truthy(new Evaluator(parsed, contextOf(state), STATUS_FUNCTIONS).evaluate())
}

function jobOf(state: ConditionState, job: string): Workflow['jobs'][string] {
  const workflow = state.workflow
  if (workflow === undefined) throw new Error('ワークフローをまだ読んでいません')
  const found = Object.entries(workflow.jobs).find(([name]) => name === job)?.[1]
  if (found === undefined) throw new Error(`ワークフローに ${job} の job がありません`)
  return found
}

function isJobRunning(state: ConditionState, job: string): boolean {
  return isTrue(state, jobOf(state, job).if)
}

// App のトークンを発行する step は、id が app-token の step
function appTokenStep(state: ConditionState, job: string): z.infer<typeof STEP> {
  const found = jobOf(state, job).steps?.find(step => step.id === APP_TOKEN_STEP)
  if (found === undefined) throw new Error(`${job} の job に、id が ${APP_TOKEN_STEP} の step がありません`)
  return found
}

Given('{word}.yml があり、変数 {word} だけが登録されている', function (this: World, name: string, variable: string) {
  const state = stateOf(this)
  state.workflow = readTemplate(name)
  state.variables = { [variable]: 'Iv23li0000000000' }
})

Given('{word}.yml があり、変数 {word} と、true の {word} がある', function (this: World, name: string, variable: string, flag: string) {
  const state = stateOf(this)
  state.workflow = readTemplate(name)
  state.variables = { [variable]: 'Iv23li0000000000', [flag]: 'true' }
})

Given('{word}.yml があり、board-sync の App の変数が設定されている', function (this: World, name: string) {
  const state = stateOf(this)
  state.workflow = readTemplate(name)
  state.variables = { PECOT_WORKFLOW_APP_CLIENT_ID: 'Iv23li0000000000' }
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

Then('{word} の job の App のトークンを発行する step が実行される', function (this: World, job: string) {
  const state = stateOf(this)
  const step = appTokenStep(state, job)
  if (!isTrue(state, step.if)) throw new Error(`${job} の job の App のトークンを発行する step の if が偽になり、step がスキップされます: ${step.if ?? ''}`)
})

Then('{word} の job の app-token の step が、{word} と {word} を読む', function (this: World, job: string, variable: string, secret: string) {
  const step = appTokenStep(stateOf(this), job)
  const clientId = String(step.with?.['client-id'])
  if (clientId !== `\${{ vars.${variable} }}`) throw new Error(`client-id が変数 ${variable} を読みません: ${clientId}`)
  const privateKey = String(step.with?.['private-key'])
  if (privateKey !== `\${{ secrets.${secret} }}`) throw new Error(`private-key が secret ${secret} を読みません: ${privateKey}`)
})

Then('{word} の job の App のトークンを発行する step がスキップされる', function (this: World, job: string) {
  const state = stateOf(this)
  const step = appTokenStep(state, job)
  if (isTrue(state, step.if)) throw new Error(`${job} の job の App のトークンを発行する step の if が真になり、step が実行されます: ${step.if ?? ''}`)
})

Then('{word} の job は、App のトークンが無い場合に secret {word} でボードを同期する', function (this: World, job: string, secret: string) {
  const tokens = (jobOf(stateOf(this), job).steps ?? []).map(step => String(step.with?.['token'] ?? ''))
  const expected = `\${{ steps.${APP_TOKEN_STEP}.outputs.token || secrets.${secret} }}`
  if (!tokens.includes(expected)) throw new Error(`${job} の job に、token が ${expected} の step がありません: ${JSON.stringify(tokens)}`)
})
