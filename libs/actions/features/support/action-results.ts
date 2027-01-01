// pecot の action を 1 つ起動した結果。起動する step と、結果を確認する step が共有する
import type { World } from '@cucumber/cucumber'

export interface ActionResult {
  readonly action: string
  readonly log: string
  readonly exitCode: number
}

const RESULTS = new WeakMap<World, ActionResult>()

export function recordActionResult(world: World, result: ActionResult): void {
  RESULTS.set(world, result)
}

export function actionResultOf(world: World, action: string): ActionResult {
  const found = RESULTS.get(world)
  if (found?.action !== action) throw new Error(`${action} の action をまだ起動していません`)
  return found
}

/**
action を直接起動した結果が、失敗であることを確認する
*/
export function requireFailed(world: World, action: string): void {
  const { exitCode, log } = actionResultOf(world, action)
  if (exitCode === 0) throw new Error(`${action} の action が終了コード 0 で終了し、step が成功します: ${log}`)
}
