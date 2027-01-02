// When の実行で、ワークフローの step が出力したログ
import type { World } from '@cucumber/cucumber'

const LOGS = new WeakMap<World, string>()

export function setStepLog(world: World, log: string): void {
  LOGS.set(world, log)
}

/**
実行したすべての step のログ。実行した順
*/
export function stepLogOf(world: World): string {
  const log = LOGS.get(world)
  if (log === undefined) throw new Error('ワークフローをまだ実行していません')
  return log
}
