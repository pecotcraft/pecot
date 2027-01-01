import path from 'node:path'
import process from 'node:process'

import { setWorldConstructor, World } from '@cucumber/cucumber'

import { connectGithubMcp } from '../../infra/github-mcp.js'
import type { GithubMcp } from '../../infra/github-mcp.js'
import type { ToolCaller } from '../../infra/sandbox-snapshot.js'
import type { SandboxTarget } from '../../infra/sandbox-target.js'
import { newRunDirectory } from '../run-directory.js'
import { sandboxToken } from './sandbox-tokens.js'

/**
@eval の無い Scenario の実行の状態。GitHub の読み書きは、公式の GitHub MCP サーバで行う
*/
export class AssertWorld extends World {
  #github: Promise<GithubMcp> | undefined
  readonly startedAt = new Date().toISOString()
  readonly runDirectory = newRunDirectory()
  readonly commands: string[] = []
  /**
  子のプロセスの作業のディレクトリ。@github では検証用のリポを clone する
  */
  readonly childCwd = path.join(this.runDirectory, 'work')
  commandOutput = ''
  commandExitCode = 0
  sandbox: SandboxTarget | undefined
  /**
  After が失敗にする理由
  */
  cleanupFailure: string | undefined
  readonly afterScenario: (() => Promise<void>)[] = []

  /**
  公式の GitHub MCP サーバにつなぐ。Scenario の中では 1 つのつなぎを使い回す
  */
  github(): Promise<ToolCaller> {
    this.#github ??= connectGithubMcp()
    return this.#github
  }

  /**
  残りが短い GH_TOKEN を更新する。更新したら、次の github() が新しいトークンで接続し直す
  */
  async refreshToken(): Promise<void> {
    const fresh = sandboxToken()
    if (fresh === undefined || fresh === process.env['GH_TOKEN']) return
    process.env['GH_TOKEN'] = fresh
    await this.closeGithub()
  }

  /**
  公式の GitHub MCP サーバとのつなぎを閉じる。afterScenario の片付けの後に呼ぶ
  */
  async closeGithub(): Promise<void> {
    const connecting = this.#github
    this.#github = undefined
    if (connecting === undefined) return
    try {
      const client = await connecting
      await client.close()
    }
    catch {
      // つなげなかったときは、step がその失敗を返している
    }
  }
}

setWorldConstructor(AssertWorld)
