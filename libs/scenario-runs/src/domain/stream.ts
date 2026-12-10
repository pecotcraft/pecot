/**
子のセッションが公式の MCP で作った Issue・PR
*/
export interface CreatedItem {
  readonly kind: 'issue' | 'pull'
  readonly number: number
  readonly title: string
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function blocks(line: unknown, type: string): Readonly<Record<string, unknown>>[] {
  return isRecord(line) && isRecord(line['message']) && Array.isArray(line['message']['content']) ? line['message']['content'].filter((block): block is Readonly<Record<string, unknown>> => isRecord(block) && block['type'] === type) : []
}

function resultText(block: Readonly<Record<string, unknown>>): string {
  const content = block['content']
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map(part => (isRecord(part) && typeof part['text'] === 'string' ? part['text'] : '')).join('\n')
}

function createdNumber(text: string): number | undefined {
  try {
    const parsed: unknown = JSON.parse(text)
    if (isRecord(parsed) && typeof parsed['number'] === 'number') return parsed['number']
  }
  catch {
    // JSON でない結果は URL から番号を読む
  }
  const match = /\/(?:issues|pull)\/(\d+)/.exec(text)
  return match?.[1] === undefined ? undefined : Number(match[1])
}

function createdKind(name: unknown, input: unknown): 'issue' | 'pull' | undefined {
  if (typeof name !== 'string' || !isRecord(input)) return undefined
  if (name.endsWith('__issue_write') && input['method'] === 'create') return 'issue'
  if (name.endsWith('__create_pull_request')) return 'pull'
  return undefined
}

/**
stream-json から、公式の MCP の issue_write（create）と create_pull_request が作った Issue・PR を集める。失敗した呼び出しは除く
*/
export function createdItems(lines: readonly unknown[]): CreatedItem[] {
  const calls = new Map<string, { kind: 'issue' | 'pull', title: string }>()
  const items: CreatedItem[] = []
  for (const line of lines) {
    for (const use of blocks(line, 'tool_use')) {
      const kind = createdKind(use['name'], use['input'])
      if (kind === undefined || typeof use['id'] !== 'string' || !isRecord(use['input'])) {
        continue
      }
      const title = use['input']['title']
      calls.set(use['id'], { kind, title: typeof title === 'string' ? title : '' })
    }
    for (const result of blocks(line, 'tool_result')) {
      const call = typeof result['tool_use_id'] === 'string' ? calls.get(result['tool_use_id']) : undefined
      const number = call === undefined || result['is_error'] === true ? undefined : createdNumber(resultText(result))
      if (call !== undefined && number !== undefined) items.push({ ...call, number })
    }
  }
  return items
}

/**
result の行の permission_denials の件数の合計
*/
export function permissionDenials(lines: readonly unknown[]): number {
  return lines
    .filter(line => isRecord(line) && line['type'] === 'result' && Array.isArray(line['permission_denials']))
    .reduce<number>((total, line) => total + (isRecord(line) && Array.isArray(line['permission_denials']) ? line['permission_denials'].length : 0), 0)
}

export interface ToolCall {
  readonly name: string
  readonly input: Readonly<Record<string, unknown>>
}

/**
子のセッションのツールの呼び出し。Claude Code の stream-json の tool_use を読む
*/
export function toolCalls(lines: readonly unknown[]): ToolCall[] {
  const calls: ToolCall[] = []
  for (const line of lines) {
    for (const use of blocks(line, 'tool_use')) {
      calls.push({ name: String(use['name']), input: isRecord(use['input']) ? use['input'] : {} })
    }
  }
  return calls
}

/**
呼び出したスキルの名前。Skill のツールの skill の値
*/
export function calledSkills(lines: readonly unknown[]): string[] {
  return toolCalls(lines)
    .filter(call => call.name === 'Skill')
    .map(call => (typeof call.input['skill'] === 'string' ? call.input['skill'] : ''))
}

function isInit(line: unknown): boolean {
  return isRecord(line) && line['type'] === 'system' && line['subtype'] === 'init'
}

/**
記録の system/init の行の数。依頼ごとに 1 つ以上出る
*/
export function initCount(lines: readonly unknown[]): number {
  return lines.filter(line => isInit(line)).length
}

/**
記録の最後の system/init の行。プラグインのサーバは最初の依頼の init では pending のことがあり、後の依頼の init に接続した状態が出る
*/
export function lastInit(lines: readonly unknown[]): Readonly<Record<string, unknown>> | undefined {
  const init = lines.findLast(line => isInit(line))
  return isRecord(init) ? init : undefined
}

/**
最後の system/init で、サーバが connected でなければ、そのサーバの状態を示して止める。名前は、そのものか `:<名前>` で終わるものを探す
*/
export function assertServerConnected(lines: readonly unknown[], server: string): void {
  const init = lastInit(lines)
  const servers = init !== undefined && Array.isArray(init['mcp_servers']) ? init['mcp_servers'].filter(entry => isRecord(entry)) : []
  const found = servers.find(entry => entry['name'] === server || String(entry['name']).endsWith(`:${server}`))
  if (found?.['status'] !== 'connected') {
    throw new Error(`最後の system/init で ${server} が connected でありません: ${JSON.stringify(found ?? servers)}`)
  }
}
