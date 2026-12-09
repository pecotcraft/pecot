import { randomBytes } from 'node:crypto'
import path from 'node:path'

import { setWorldConstructor, World } from '@cucumber/cucumber'

import type { SandboxState, ToolCaller } from '../infra/sandbox-snapshot.js'
import type { SandboxTarget } from '../infra/sandbox-target.js'
import { RUNS_ROOT, ThreadBridge } from '../infra/thread-bridge.js'

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..')

function runId(): string {
  return `${new Date().toISOString().replaceAll(/[-:]/g, '').replace(/\..*$/, '')}-${randomBytes(4).toString('hex')}`
}

/**
依頼ごとのセッションの記録の行と、その依頼の後に読んだ検証用のリポとボードの状態
*/
export interface TurnState {
  readonly turn: number
  readonly lines: readonly unknown[]
  readonly sandbox?: SandboxState | undefined
}

/**
1 つの Scenario の実行の状態。GitHub の読み書きと試験のスレッドは、記録を取るスレッドに bridge で頼む
*/
export class ScenarioWorld extends World {
  readonly startedAt = new Date().toISOString()
  readonly runDirectory = path.join(RUNS_ROOT, runId())
  readonly bridge = new ThreadBridge(this.runDirectory)
  readonly pluginDirs: string[] = []
  /**
  Given で読み込むと決めたプラグインの名前。スレッドの init の plugins で確かめる
  */
  readonly plugins: string[] = []
  readonly commands: string[] = []
  childCwd = path.join(this.runDirectory, 'work')
  streamFile: string | undefined
  lines: readonly unknown[] = []
  commandOutput = ''
  commandExitCode = 0
  /**
  Copilot CLI を起動するときは copilot。ほかは試験のスレッドか本番の作業の観測
  */
  cli: 'thread' | 'copilot' = 'thread'
  copilotAgent: string | undefined
  sandbox: SandboxTarget | undefined
  /**
  記録を取るスレッドが選んだセッション。試験のスレッドか、観測した本番の作業のスレッド
  */
  sessionId: string | undefined
  /**
  Scenario の名前と .feature のパスと Given の文。Before が入れる
  */
  scenarioName = ''
  featureUri = ''
  readonly givenTexts: string[] = []
  readonly turns: TurnState[] = []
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
      throw new Error('{{prefix}} を使うには、先に「流す先に検証用のリポとボードを使う」を置いてください')
    }
    return text.split('{{prefix}}').join(this.sandbox.titlePrefix)
  }
}

setWorldConstructor(ScenarioWorld)
