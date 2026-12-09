import type { CreatedItem } from '../domain/stream.js'
import type { SandboxTarget } from './sandbox-target.js'

/**
公式の MCP のツールを呼ぶ口。GithubMcp と、テストの偽物が満たす
*/
export interface ToolCaller {
  call(name: string, arguments_: Readonly<Record<string, unknown>>): Promise<unknown>
}

export interface BranchHead {
  readonly name: string
  readonly sha: string
}

export interface SandboxItemState {
  readonly number: number
  readonly title: string
  readonly state: string
  readonly fields: Readonly<Record<string, string>>
}

export interface SandboxState {
  readonly mainSha: string
  readonly branches: readonly BranchHead[]
  readonly issues: readonly SandboxItemState[]
  readonly pulls: readonly SandboxItemState[]
}

const PER_PAGE = 100
const BOARD_FIELDS: readonly string[] = ['Status', 'pecot-status']

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function repositoryName(target: SandboxTarget): string {
  return target.repo.split('/', 2)[1] ?? target.repo
}

async function allBranches(github: ToolCaller, target: SandboxTarget): Promise<BranchHead[]> {
  const heads: BranchHead[] = []
  for (let page = 1; ; page += 1) {
    const result = await github.call('list_branches', { owner: target.owner, repo: repositoryName(target), perPage: PER_PAGE, page })
    const entries = Array.isArray(result) ? result : []
    for (const entry of entries) {
      if (isRecord(entry) && typeof entry['name'] === 'string' && typeof entry['sha'] === 'string') heads.push({ name: entry['name'], sha: entry['sha'] })
    }
    if (entries.length < PER_PAGE) return heads
  }
}

function fieldValues(item: Readonly<Record<string, unknown>>): Record<string, string> {
  const values: Record<string, string> = {}
  const entries: readonly unknown[] = Array.isArray(item['fields']) ? item['fields'] : []
  for (const field of entries) {
    if (isRecord(field) && typeof field['name'] === 'string' && isRecord(field['value']) && typeof field['value']['name'] === 'string') {
      Object.assign(values, { [field['name']]: field['value']['name'] })
    }
  }
  return values
}

/**
題に接頭辞のあるボードのカードの欄。キーは Issue・PR の番号
*/
async function boardFields(github: ToolCaller, target: SandboxTarget): Promise<Map<number, Record<string, string>>> {
  const fields = new Map<number, Record<string, string>>()
  let after: string | undefined
  do {
    const result = await github.call('projects_list', {
      method: 'list_project_items',
      owner: target.owner,
      owner_type: 'org',
      project_number: target.projectNumber,
      field_names: BOARD_FIELDS,
      query: target.titlePrefix.slice(5, -1),
      perPage: 50,
      ...(after !== undefined && { after }),
    })
    const page = isRecord(result) && isRecord(result['items']) ? result['items'] : {}
    const items: readonly unknown[] = Array.isArray(page['items']) ? page['items'] : []
    for (const item of items) {
      if (!isRecord(item) || !isRecord(item['content'])) continue
      const content = item['content']
      if (content['repository'] === target.repo && typeof content['number'] === 'number') {
        fields.set(content['number'], fieldValues(item))
      }
    }
    const pageInfo = isRecord(page['pageInfo']) ? page['pageInfo'] : {}
    after = pageInfo['hasNextPage'] === true && typeof pageInfo['nextCursor'] === 'string' ? pageInfo['nextCursor'] : undefined
  } while (after !== undefined)
  return fields
}

async function itemState(github: ToolCaller, target: SandboxTarget, item: CreatedItem, fields: Map<number, Record<string, string>>): Promise<SandboxItemState> {
  const result = await github.call('issue_read', { method: 'get', owner: target.owner, repo: repositoryName(target), issue_number: item.number })
  const record = isRecord(result) ? result : {}
  return {
    number: item.number,
    title: typeof record['title'] === 'string' ? record['title'] : item.title,
    state: typeof record['state'] === 'string' ? record['state'] : 'unknown',
    fields: fields.get(item.number) ?? {},
  }
}

/**
検証用のリポの main の先頭、作った Issue の番号で終わるブランチ、作った Issue・PR の状態とボードの欄を読む
*/
export async function readSandbox(github: ToolCaller, target: SandboxTarget, created: readonly CreatedItem[]): Promise<SandboxState> {
  const heads = await allBranches(github, target)
  const issueNumbers = created.filter(item => item.kind === 'issue').map(item => item.number)
  const fields = created.length === 0 ? new Map<number, Record<string, string>>() : await boardFields(github, target)
  const issues: SandboxItemState[] = []
  const pulls: SandboxItemState[] = []
  for (const item of created) {
    const state = await itemState(github, target, item, fields)
    if (item.kind === 'issue') issues.push(state)
    else pulls.push(state)
  }
  return {
    mainSha: heads.find(head => head.name === 'main')?.sha ?? '',
    branches: heads.filter(head => issueNumbers.some(number => head.name.endsWith(`/${String(number)}`))),
    issues,
    pulls,
  }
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
