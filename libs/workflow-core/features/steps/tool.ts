import assert from 'node:assert/strict'

import { snapshot } from './stack.js'
import { outcomeOf } from './world.js'
import type { CoreWorld } from './world.js'

/**
When の処理を呼び出し、結果と経過時間を保存する。スタックを使う Scenario では、実行の前の状態も保存する
*/
export async function runTool(world: CoreWorld, action: () => unknown): Promise<void> {
  if (world.currentStack !== undefined) world.before ??= snapshot(world.currentStack)
  const startedAt = Date.now()
  world.outcome = await outcomeOf(action)
  world.elapsed = Date.now() - startedAt
}

export function resultOf(world: CoreWorld): unknown {
  const { outcome } = world
  assert.ok(outcome, 'When の step が実行されていない')
  if ('error' in outcome) throw outcome.error
  return outcome.value
}

export function errorOf(world: CoreWorld): unknown {
  const { outcome } = world
  assert.ok(outcome, 'When の step が実行されていない')
  assert.ok('error' in outcome, 'エラーが発生しなかった')
  return outcome.error
}

export function elapsedOf(world: CoreWorld): number {
  assert.ok(world.elapsed !== undefined, '経過時間を計測していない')
  return world.elapsed
}
