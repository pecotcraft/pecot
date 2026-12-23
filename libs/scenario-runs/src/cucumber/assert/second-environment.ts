import process from 'node:process'

import { Before } from '@cucumber/cucumber'

import { environmentFor } from '../../domain/parallel-assign.js'
import { secondEnvironment } from '../../infra/sandbox-target.js'

interface Pickle {
  readonly steps: readonly { readonly text: string }[]
}

// 書き先の環境変数は Scenario ごとに書き換えるので、読み込んだときの値を元にする
const FIRST = { PECOT_SANDBOX_REPOSITORY: process.env['PECOT_SANDBOX_REPOSITORY'], PECOT_SANDBOX_PROJECT_NUMBER: process.env['PECOT_SANDBOX_PROJECT_NUMBER'] }
const SECOND = secondEnvironment()
const isNever: (pickle: Pickle) => boolean = () => false
const scenarios = { isOnSecond: isNever }

/**
2 つ目のテスト環境が渡されているか
*/
export function hasSecondEnvironment(): boolean {
  return SECOND !== undefined
}

/**
2 つ目のテスト環境で実行する Scenario を決める。ほかの Scenario と同じリポで実行できない Scenario を渡す
*/
export function setSecondEnvironmentScenarios(isOnSecond: (pickle: Pickle) => boolean): void {
  scenarios.isOnSecond = isOnSecond
}

function setOrDelete(name: 'PECOT_SANDBOX_REPOSITORY' | 'PECOT_SANDBOX_PROJECT_NUMBER', value: string | undefined): void {
  if (value === undefined) Reflect.deleteProperty(process.env, name)
  // eslint-disable-next-line security/detect-object-injection -- name は上の 2 つの名前
  else process.env[name] = value
}

// ほかの hook が書き先を読む前に実行するよう、assert/index.ts の最初に読み込む
Before({ name: '書き先のテスト環境を選ぶ' }, ({ pickle }) => {
  const target = environmentFor(scenarios.isOnSecond(pickle), FIRST, SECOND)
  setOrDelete('PECOT_SANDBOX_REPOSITORY', target['PECOT_SANDBOX_REPOSITORY'])
  setOrDelete('PECOT_SANDBOX_PROJECT_NUMBER', target['PECOT_SANDBOX_PROJECT_NUMBER'])
})
