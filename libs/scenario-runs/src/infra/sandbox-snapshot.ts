import type { CreatedItem } from '../domain/stream.js'
import type { SandboxTarget } from './sandbox-target.js'
import type { Completed } from './server-error.js'

/**
公式の MCP のツールを呼ぶ口。GithubMcp と、テストダブルが満たす
*/
export interface ToolCaller {
  /**
  completed は、エラーを返した呼び出しが完了しているかを確認する関数
  */
  call(name: string, arguments_: Readonly<Record<string, unknown>>, completed?: () => Completed<unknown> | undefined): Promise<unknown>
}

function repositoryName(target: SandboxTarget): string {
  return target.repo.split('/', 2)[1] ?? target.repo
}

/**
作った Issue・PR を閉じる。閉じられなかったものの番号と理由を返す
*/
export async function closeCreated(github: ToolCaller, target: SandboxTarget, created: readonly CreatedItem[]): Promise<string[]> {
  const failures: string[] = []
  for (const item of created) {
    try {
      await (item.kind === 'issue'
        ? github.call('issue_write', { method: 'update', owner: target.owner, repo: repositoryName(target), issue_number: item.number, state: 'closed', state_reason: 'not_planned' })
        : github.call('update_pull_request', { owner: target.owner, repo: repositoryName(target), pullNumber: item.number, state: 'closed' }))
    }
    catch (error) {
      failures.push(`#${String(item.number)}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return failures
}
