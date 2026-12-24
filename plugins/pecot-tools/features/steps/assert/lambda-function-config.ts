/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { awscliCalls, installFakeOutput, sessionOf } from './session.js'
import { structuredValue } from './structured-content.js'

const NAME_OPTION = '--function-name'

interface FunctionConfig {
  readonly FunctionName: string
  readonly Version: string
  readonly MemorySize: number
}

interface FunctionVersions {
  readonly latest: FunctionConfig
  /**
  `--qualifier` の値ごとの設定。キーは、バージョンの番号かエイリアスの名前
  */
  readonly byQualifier: Readonly<Record<string, FunctionConfig>>
}

const functionVersions = new WeakMap<AssertWorld, FunctionVersions>()

function outputOf(config: FunctionConfig): { readonly stdout: string } {
  return { stdout: JSON.stringify(config) }
}

function installVersions(world: AssertWorld, versions: FunctionVersions): void {
  functionVersions.set(world, versions)
  // 修飾子が awscli に渡らなければ、$LATEST の出力になる
  installFakeOutput(sessionOf(world), outputOf(versions.latest), {
    option: '--qualifier',
    outputs: Object.fromEntries(Object.entries(versions.byQualifier).map(([qualifier, config]) => [qualifier, outputOf(config)])),
  })
}

// Cucumber は (\d+) の値を数値に変換して渡す
Given(/^Lambda の関数 `([\w-]+)` に、メモリが (\d+) MB の `\$LATEST` と、メモリが (\d+) MB のバージョン `(\d+)` がある$/, function (this: AssertWorld, name: string, latestMemory: number, memory: number, version: number) {
  installVersions(this, {
    latest: { FunctionName: name, Version: '$LATEST', MemorySize: latestMemory },
    byQualifier: { [version]: { FunctionName: name, Version: String(version), MemorySize: memory } },
  })
})

Given(/^Lambda の関数 `([\w-]+)` のエイリアス `([\w-]+)` が、バージョン `(\d+)` を指している$/, function (this: AssertWorld, name: string, alias: string, version: number) {
  const versions = functionVersions.get(this)
  const target = new Map(Object.entries(versions?.byQualifier ?? {})).get(String(version))
  if (versions === undefined || target?.FunctionName !== name) throw new Error(`関数 ${name} のバージョン ${String(version)} がありません`)
  installVersions(this, { ...versions, byQualifier: { ...versions.byQualifier, [alias]: target } })
})

Then('結果の structuredContent の `FunctionName` が、指定した関数の名前と一致する', function (this: AssertWorld) {
  // テストダブルは名前を判定しないので、awscli に渡った名前と比べる
  const received = awscliCalls(sessionOf(this)).find(arguments_ => arguments_.includes(NAME_OPTION)) ?? []
  assert.equal(structuredValue(this, 'FunctionName'), received[received.indexOf(NAME_OPTION) + 1])
})
