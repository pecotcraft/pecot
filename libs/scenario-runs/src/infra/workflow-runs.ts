// GitHub Actions の実行の一覧
import type { GithubRequests } from './github-requests.js'

export interface WorkflowRun {
  readonly id: number
  readonly displayTitle: string
  readonly event: string
  readonly status: string
  readonly conclusion: string
  readonly headBranch: string
  readonly createdAt: string
  readonly updatedAt: string
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function parseRun(entry: unknown): WorkflowRun[] {
  if (!isRecord(entry) || typeof entry['id'] !== 'number') return []
  return [{
    id: entry['id'],
    displayTitle: textOf(entry['display_title']),
    event: textOf(entry['event']),
    status: textOf(entry['status']),
    conclusion: textOf(entry['conclusion']),
    headBranch: textOf(entry['head_branch']),
    createdAt: textOf(entry['created_at']),
    updatedAt: textOf(entry['updated_at']),
  }]
}

/**
event で開始した workflow の実行のうち、since より後に作成されたものを返す
*/
export function listRuns(github: GithubRequests, repository: string, workflow: string, event: string, since: number): WorkflowRun[] {
  const created = new Date(since).toISOString().replace(/\.\d+Z$/, 'Z')
  const output = github.gh(['api', '-X', 'GET', `repos/${repository}/actions/workflows/${workflow}/runs`, '-f', `event=${event}`, '-f', 'per_page=50', '-f', `created=>=${created}`])
  const result: unknown = JSON.parse(output.toString('utf8'))
  const runs = isRecord(result) ? result['workflow_runs'] : undefined
  return Array.isArray(runs) ? runs.flatMap(entry => parseRun(entry)) : []
}

export function describeRuns(runs: readonly WorkflowRun[]): string {
  return runs.map(run => `${String(run.id)} ${run.displayTitle} (${run.event}, ${run.status}, ${run.conclusion || '-'}) 作成 ${run.createdAt} 更新 ${run.updatedAt}`).join('; ') || 'なし'
}
