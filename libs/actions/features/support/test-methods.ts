// Scenario の実行の方法。同じ文の step を、テストレベルごとの方法で実行するために使用する
import type { World } from '@cucumber/cucumber'

import { AssertWorld } from '../../../../tools/scenario-runs/src/cucumber/assert/world.js'

/**
実物の GitHub の実行の終わりを待つ step の上限（ミリ秒）
*/
export const SANDBOX_TIMEOUT = 60 * 60 * 1000

/**
expression はワークフローの式だけを評価し、action は評価した入力で action も起動する。runner はテストダブルの runner で、github は実物の GitHub でワークフローを実行する
*/
export type TestMethod = 'expression' | 'action' | 'runner' | 'github'

const METHODS = new WeakMap<World, TestMethod>()

export function setTestMethod(world: World, method: TestMethod): void {
  METHODS.set(world, method)
}

export function testMethodOf(world: World): TestMethod {
  const found = METHODS.get(world)
  if (found === undefined) throw new Error('Scenario に、実行の方法を決めるタグがありません')
  return found
}

/**
実物の GitHub で実行する Scenario の World を返す。ほかの Scenario では undefined
*/
export function sandboxWorldOf(world: World): AssertWorld | undefined {
  if (testMethodOf(world) !== 'github') return undefined
  if (!(world instanceof AssertWorld)) throw new TypeError('World が、テスト環境の World ではありません')
  return world
}
