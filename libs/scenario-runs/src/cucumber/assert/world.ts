import path from 'node:path'

import { setWorldConstructor, World } from '@cucumber/cucumber'

import type { ToolCaller } from '../../infra/sandbox-snapshot.js'
import type { SandboxTarget } from '../../infra/sandbox-target.js'
import { ThreadBridge } from '../../infra/thread-bridge.js'
import { newRunDirectory } from '../run-directory.js'

/**
@eval の無い Scenario の実行の状態。GitHub の読み書きは、記録を取るスレッドに bridge で頼む
*/
export class AssertWorld extends World {
  readonly startedAt = new Date().toISOString()
  readonly runDirectory = newRunDirectory()
  readonly bridge = new ThreadBridge(this.runDirectory)
  readonly commands: string[] = []
  /**
  子のプロセスの作業のディレクトリ。@sandbox では検証用のリポを clone する
  */
  readonly childCwd = path.join(this.runDirectory, 'work')
  commandOutput = ''
  commandExitCode = 0
  sandbox: SandboxTarget | undefined
  /**
  After が失敗にする理由。実行の記録の結果にも使う
  */
  cleanupFailure: string | undefined
  readonly afterScenario: (() => Promise<void>)[] = []

  github(): Promise<ToolCaller> {
    return Promise.resolve(this.bridge)
  }
}

setWorldConstructor(AssertWorld)
