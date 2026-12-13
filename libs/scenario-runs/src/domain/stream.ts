/**
検証用のリポに作った Issue・PR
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
