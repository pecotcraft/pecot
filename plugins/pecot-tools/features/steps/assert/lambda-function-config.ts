/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { useAccountProfile } from './aws-profiles.js'
import { awscliCalls, callForEachFailure, callTool, installFakeOutput, sessionOf } from './session.js'
import { structuredValue } from './structured-content.js'

const TOOL = 'aws_lambda_get_function_configuration'
const NAME_OPTION = '--function-name'

interface FunctionConfig {
  readonly FunctionName: string
  readonly Version: string
  readonly MemorySize: number
}

interface FunctionVersions {
  readonly latest: FunctionConfig
  /**
  `--qualifier` の値ごとの設定。キーは、バージョンの番号
  */
  readonly byQualifier: Readonly<Record<string, FunctionConfig>>
}

function outputOf(config: FunctionConfig): { readonly stdout: string } {
  return { stdout: JSON.stringify(config) }
}

function installVersions(world: AssertWorld, versions: FunctionVersions): void {
  // 修飾子が awscli に渡らなければ、$LATEST の出力になる
  installFakeOutput(sessionOf(world), outputOf(versions.latest), {
    option: '--qualifier',
    outputs: Object.fromEntries(Object.entries(versions.byQualifier).map(([qualifier, config]) => [qualifier, outputOf(config)])),
  })
}

// Cucumber は (\d+) の値を数値に変換して渡す
Given(/^Lambda の関数 ([\w-]+) に、メモリが (\d+) MB の最新のコードと、メモリが (\d+) MB のバージョン (\d+) がある$/, function (this: AssertWorld, name: string, latestMemory: number, memory: number, version: number) {
  installVersions(this, {
    latest: { FunctionName: name, Version: '$LATEST', MemorySize: latestMemory },
    byQualifier: { [version]: { FunctionName: name, Version: String(version), MemorySize: memory } },
  })
})

Given('Lambda に、エージェントの認証情報では設定を取得できない関数がある', function (this: AssertWorld) {
  useAccountProfile(sessionOf(this))
})

When(/^エージェントが、関数 ([\w-]+) のバージョン (\d+) の設定を取得する$/, async function (this: AssertWorld, name: string, version: number) {
  await callTool(sessionOf(this), TOOL, { function_name: name, qualifier: String(version) })
})

When(/^エージェントが、関数 ([\w-]+) の設定を取得する$/, async function (this: AssertWorld, name: string) {
  await callTool(sessionOf(this), TOOL, { function_name: name })
})

When('エージェントが、その関数の設定を取得する', async function (this: AssertWorld) {
  await callTool(sessionOf(this), TOOL, { function_name: 'pecot-denied-function' })
})

When('エージェントが、関数の名前を空にして、関数の設定を取得する', async function (this: AssertWorld) {
  await callTool(sessionOf(this), TOOL, { function_name: '', region: 'ap-northeast-1' })
})

When('エージェントが、制御文字を含む名前を指定して、関数の設定を取得する', async function (this: AssertWorld) {
  await callTool(sessionOf(this), TOOL, { function_name: 'a\u{1}b' })
})

When('エージェントが、エラーごとに、関数の設定を取得する', async function (this: AssertWorld) {
  await callForEachFailure(sessionOf(this), TOOL, { function_name: 'x' })
})

Then(/^関数 ([\w-]+) の設定が返る$/, function (this: AssertWorld, name: string) {
  assert.equal(structuredValue(this, 'FunctionName'), name)
  // テストダブルは名前を判定しないので、awscli に渡った名前とも比べる
  const received = awscliCalls(sessionOf(this)).find(arguments_ => arguments_.includes(NAME_OPTION)) ?? []
  assert.equal(received[received.indexOf(NAME_OPTION) + 1], name)
})

Then(/^設定のバージョンが、(\d+) になる$/, function (this: AssertWorld, version: number) {
  assert.equal(structuredValue(this, 'Version'), String(version))
})

Then(/^メモリが、(\d+) MB になる$/, function (this: AssertWorld, memory: number) {
  assert.equal(structuredValue(this, 'MemorySize'), memory)
})
