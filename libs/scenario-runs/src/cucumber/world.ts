import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import path from 'node:path'

import { setWorldConstructor, World } from '@cucumber/cucumber'

import { connectGithubMcp } from '../infra/github-mcp.js'
import type { GithubMcp } from '../infra/github-mcp.js'
import type { SandboxState } from '../infra/sandbox-snapshot.js'
import type { SandboxTarget } from '../infra/sandbox-target.js'

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..')

function runId(): string {
  return `${new Date().toISOString().replaceAll(/[-:]/g, '').replace(/\..*$/, '')}-${randomBytes(4).toString('hex')}`
}

/**
依頼ごとの result の後に読んだ、検証用のリポとボードと代役の状態
*/
export interface TurnState {
  readonly turn: number
  readonly lines: readonly unknown[]
  readonly stubCalls: readonly StubCall[]
  readonly sandbox?: SandboxState | undefined
}

export interface StubCall {
  readonly server: string
  readonly tool: string
  readonly arguments: Readonly<Record<string, unknown>>
}

/**
1 つの Scenario の実行の状態。子のセッションの作業ディレクトリと写しは、pecot のリポの外に置く
*/
export class ScenarioWorld extends World {
  #github: GithubMcp | undefined
  readonly startedAt = new Date().toISOString()
  readonly runDirectory = path.join(homedir(), '.cache', 'pecot', 'scenario-runs', runId())
  readonly pluginDirs: string[] = []
  readonly commands: string[] = []
  childCwd = path.join(this.runDirectory, 'work')
  streamFile: string | undefined
  lines: readonly unknown[] = []
  commandOutput = ''
  commandExitCode = 0
  /**
  子の CLI。Given で Copilot CLI を選ぶと copilot になる
  */
  cli: 'claude' | 'copilot' = 'claude'
  /**
  Copilot CLI に足す環境変数（BYOK の応答役）と、子に渡す --agent
  */
  readonly copilotEnvironment: Record<string, string> = {}
  copilotAgent: string | undefined
  /**
  子の claude に --mcp-config で渡すサーバ
  */
  readonly mcpServers: Record<string, unknown> = {}
  sandbox: SandboxTarget | undefined
  /**
  代役の呼び出しの記録と、テストが書く代役の応答
  */
  readonly stubLog = path.join(this.runDirectory, 'stub-calls.jsonl')
  readonly stubResponses = path.join(this.runDirectory, 'stub-responses.json')
  readonly turns: TurnState[] = []
  /**
  Copilot CLI の応答役が受けた依頼の記録。依頼の本体の tools に、読み込んだサーバのツールが並ぶ
  */
  readonly modelLog = path.join(this.runDirectory, 'model-requests.jsonl')
  /**
  After が失敗にする理由。実行の記録の結果にも使う
  */
  cleanupFailure: string | undefined
  readonly afterScenario: (() => Promise<void>)[] = []
  async github(): Promise<GithubMcp> {
    this.#github ??= await connectGithubMcp()
    return this.#github
  }

  async closeGithub(): Promise<void> {
    await this.#github?.close()
    this.#github = undefined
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
