import path from 'node:path'

import { setWorldConstructor, World } from '@cucumber/cucumber'

import type { ToolCaller } from '../../infra/sandbox-snapshot.js'
import type { SandboxTarget } from '../../infra/sandbox-target.js'
import { ThreadBridge } from '../../infra/thread-bridge.js'
import { newRunDirectory } from '../run-directory.js'

/**
@eval の無い Scenario の実行の状態。GitHub の読み書きと試験のスレッドは、記録を取るスレッドに bridge で頼む
*/
export class AssertWorld extends World {
  readonly startedAt = new Date().toISOString()
  readonly runDirectory = newRunDirectory()
  readonly bridge = new ThreadBridge(this.runDirectory)
  /**
  Given で読み込むと決めたプラグインの名前。スレッドの init の plugins で確かめる
  */
  readonly plugins: string[] = []
  readonly commands: string[] = []
  /**
  子のプロセスの作業のディレクトリ。@sandbox では検証用のリポを clone する
  */
  readonly childCwd = path.join(this.runDirectory, 'work')
  streamFile: string | undefined
  lines: readonly unknown[] = []
  commandOutput = ''
  commandExitCode = 0
  sandbox: SandboxTarget | undefined
  /**
  記録を取るスレッドが立てた試験のスレッドのセッション
  */
  sessionId: string | undefined
  /**
  Scenario の名前と .feature のパス。Before が入れる
  */
  scenarioName = ''
  featureUri = ''
  /**
  After が失敗にする理由。実行の記録の結果にも使う
  */
  cleanupFailure: string | undefined
  readonly afterScenario: (() => Promise<void>)[] = []

  github(): Promise<ToolCaller> {
    return Promise.resolve(this.bridge)
  }

  /**
  doc string の {{prefix}} を、Given で決めた検証用の題の接頭辞に替える
  */
  fill(text: string): string {
    if (!text.includes('{{prefix}}')) {
      return text
    }
    if (this.sandbox === undefined) {
      throw new Error('{{prefix}} を使うには、Scenario に @sandbox のタグを付けてください')
    }
    return text.split('{{prefix}}').join(this.sandbox.titlePrefix)
  }
}

setWorldConstructor(AssertWorld)
