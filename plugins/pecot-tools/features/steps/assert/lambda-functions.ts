/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { awscliCalls, callTool, installFakeOutput, lastCallOf, resultOf, sessionOf } from './session.js'
import { structuredValue } from './structured-content.js'

const TOOL = 'aws_lambda_list_functions'
const REGION_OPTION = '--region'
const REDACTED = '[redacted]'

/**
Given で指定したリージョン。Then で、awscli が受け取ったリージョンと比べる
*/
const expectedRegions = new WeakMap<AssertWorld, string>()

function installFunctions(world: AssertWorld, region: string, names: readonly string[]): void {
  expectedRegions.set(world, region)
  const functions = names.map(name => ({ FunctionName: name, Runtime: 'nodejs22.x' }))
  installFakeOutput(sessionOf(world), { stdout: JSON.stringify({ Functions: functions }) })
}

/**
テストダブルはリージョンを判定しないので、結果の関数名と一緒に、awscli が受け取ったリージョンも比べる
*/
function assertFunctions(world: AssertWorld, names: readonly string[]): void {
  const functions = structuredValue(world, 'Functions')
  const received = awscliCalls(sessionOf(world)).find(arguments_ => arguments_[1] === 'list-functions')
  if (received === undefined) throw new Error('awscli の lambda list-functions が実行されていません')
  assert.deepEqual(
    {
      names: Array.isArray(functions) ? functions.map((item: unknown) => (isRecord(item) ? item['FunctionName'] : item)) : functions,
      region: received[received.indexOf(REGION_OPTION) + 1],
    },
    { names, region: expectedRegions.get(world) },
  )
}

Given(/^リージョン ([\w-]+) に、Lambda の関数 ([\w-]+) と ([\w-]+) がある$/, function (this: AssertWorld, region: string, first: string, second: string) {
  installFunctions(this, region, [first, second])
})

When('エージェントが、関数の一覧を取得する', async function (this: AssertWorld) {
  await callTool(sessionOf(this), TOOL, {})
})

When(/^エージェントが、リージョン ([\w-]+) の関数の一覧を取得する$/, async function (this: AssertWorld, region: string) {
  await callTool(sessionOf(this), TOOL, { region })
})

Then(/^関数 ([\w-]+) と ([\w-]+) が返る$/, function (this: AssertWorld, first: string, second: string) {
  assertFunctions(this, [first, second])
})

type Variables = Readonly<Record<string, string>>

/**
Given で用意した関数の、名前と環境変数
*/
const functionVariables = new WeakMap<AssertWorld, ReadonlyMap<string, Variables>>()

/**
関数の名前を指定した呼び出しには関数の設定を、指定しない呼び出しには関数の一覧を返す
*/
function installVariables(world: AssertWorld, functions: ReadonlyMap<string, Variables>): void {
  functionVariables.set(world, functions)
  const configs = [...functions].map(([name, variables]) => ({ FunctionName: name, Environment: { Variables: variables } }))
  installFakeOutput(sessionOf(world), { stdout: JSON.stringify({ Functions: configs }, undefined, 4) }, {
    option: '--function-name',
    outputs: Object.fromEntries(configs.map(config => [config.FunctionName, { stdout: JSON.stringify(config, undefined, 4) }])),
  })
}

function addVariables(world: AssertWorld, name: string, variables: Variables): void {
  const functions = functionVariables.get(world) ?? new Map<string, Variables>()
  installVariables(world, new Map([...functions, [name, { ...functions.get(name), ...variables }]]))
}

function variablesOf(config: unknown): unknown {
  const environment = isRecord(config) ? config['Environment'] : undefined
  return isRecord(environment) ? environment['Variables'] : undefined
}

function assertNotReturned(world: AssertWorld, values: readonly string[]): void {
  const { content, structuredContent } = resultOf(lastCallOf(sessionOf(world)))
  const returned = JSON.stringify({ content, structuredContent })
  assert.deepEqual(values.filter(value => returned.includes(value)), [])
}

Given(/^Lambda の関数 ([\w-]+) に、値が ([\w-]+) の環境変数 (\w+) がある$/, function (this: AssertWorld, name: string, value: string, variable: string) {
  addVariables(this, name, { [variable]: value })
})

Given(/^Lambda の関数 ([\w-]+) に、値が ([\w-]+) の環境変数 (\w+) と、値が ([\w-]+) の環境変数 (\w+) がある$/, function (this: AssertWorld, name: string, firstValue: string, first: string, secondValue: string, second: string) {
  addVariables(this, name, { [first]: firstValue, [second]: secondValue })
})

Given(/^同じ関数に、値が空の環境変数 (\w+) がある$/, function (this: AssertWorld, variable: string) {
  const [name] = [...functionVariables.get(this)?.keys() ?? []].slice(-1)
  if (name === undefined) throw new Error('直前の Given で、関数を用意していません')
  addVariables(this, name, { [variable]: '' })
})

Given(/^値が ([\w-]+) の環境変数 (\w+) がある Lambda の関数が 5,000 件ある$/, function (this: AssertWorld, value: string, variable: string) {
  const functions = Array.from({ length: 5000 }, (_, index) => ({ FunctionName: `function-${String(index)}`, Environment: { Variables: { [variable]: value } } }))
  installFakeOutput(sessionOf(this), { stdout: JSON.stringify({ Functions: functions }, undefined, 4) })
})

Then(/^環境変数 (\w+)・(\w+)・(\w+) の値が、伏せ字になる$/, function (this: AssertWorld, first: string, second: string, third: string) {
  assert.deepEqual(structuredValue(this, 'Environment.Variables'), { [first]: REDACTED, [second]: REDACTED, [third]: REDACTED })
})

Then(/^2 つの関数の環境変数 (\w+) と (\w+) の値が、伏せ字になる$/, function (this: AssertWorld, first: string, second: string) {
  const functions = structuredValue(this, 'Functions')
  assert.ok(Array.isArray(functions))
  assert.deepEqual(functions.map((config: unknown) => variablesOf(config)), [{ [first]: REDACTED }, { [second]: REDACTED }])
})

Then(/^途中までの結果に、環境変数の名前 (\w+) が含まれる$/, function (this: AssertWorld, expected: string) {
  assert.ok(String(structuredValue(this, 'output')).includes(expected))
})

Then(/^結果のどこにも、([\w-]+) が含まれない$/, function (this: AssertWorld, value: string) {
  assertNotReturned(this, [value])
})

Then(/^結果のどこにも、([\w-]+) と ([\w-]+) が含まれない$/, function (this: AssertWorld, first: string, second: string) {
  assertNotReturned(this, [first, second])
})
