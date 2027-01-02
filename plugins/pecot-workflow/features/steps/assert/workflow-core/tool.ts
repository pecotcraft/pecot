import assert from 'node:assert/strict'

import { snapshot } from './stack.js'
import { outcomeOf } from './state.js'
import type { CoreState } from './state.js'

/**
When の処理を呼び出し、結果と経過時間を保存する。スタックを使う Scenario では、実行の前の状態も保存する
*/
export async function runTool(core: CoreState, action: () => unknown): Promise<void> {
  if (core.currentStack !== undefined) core.before ??= snapshot(core.currentStack)
  const startedAt = Date.now()
  core.outcome = await outcomeOf(action)
  core.elapsed = Date.now() - startedAt
}

export function resultOf(core: CoreState): unknown {
  const { outcome } = core
  assert.ok(outcome, 'When の step が実行されていない')
  if ('error' in outcome) throw outcome.error
  return outcome.value
}

export function errorOf(core: CoreState): unknown {
  const { outcome } = core
  assert.ok(outcome, 'When の step が実行されていない')
  assert.ok('error' in outcome, 'エラーが発生しなかった')
  return outcome.error
}

export function elapsedOf(core: CoreState): number {
  assert.ok(core.elapsed !== undefined, '経過時間を計測していない')
  return core.elapsed
}
