import { byCodePoint } from './record.js'

const KINDS: readonly string[] = ['system', 'user', 'assistant', 'result']

interface SessionEvent {
  readonly createdAt: string
  readonly uuid: string
  readonly line: Readonly<Record<string, unknown>>
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function pageEvents(page: unknown): readonly unknown[] {
  if (!isRecord(page)) return []
  const body = isRecord(page['ccr']) ? page['ccr'] : page
  return Array.isArray(body['data']) ? body['data'] : []
}

function sessionEvent(event: unknown): SessionEvent | undefined {
  if (!isRecord(event)) return undefined
  const entries = new Map(Object.entries(event))
  const kind = KINDS.find(name => isRecord(entries.get(name)))
  const outer = kind === undefined ? undefined : entries.get(kind)
  if (kind === undefined || !isRecord(outer)) return undefined
  const inner = isRecord(outer['internal_anthropic_catchall']) ? outer['internal_anthropic_catchall'] : outer
  return {
    createdAt: typeof event['created_at'] === 'string' ? event['created_at'] : '',
    uuid: typeof outer['uuid'] === 'string' ? outer['uuid'] : '',
    line: { ...inner, type: kind },
  }
}

/**
クラウドのスレッドの記録（list_events のページ）を、stream-json と同じ行の並びにする。ページの順と重なりによらず、時刻の順に 1 回ずつ並べる
*/
export function sessionEventLines(pages: readonly unknown[]): unknown[] {
  const events = new Map<string, SessionEvent>()
  let anonymous = 0
  for (const page of pages) {
    for (const raw of pageEvents(page)) {
      const event = sessionEvent(raw)
      if (event === undefined) continue
      anonymous += 1
      events.set(event.uuid === '' ? `anonymous-${String(anonymous)}` : event.uuid, event)
    }
  }
  return Array.from(events.values(), event => event)
    .toSorted((left, right) => byCodePoint(left.createdAt, right.createdAt))
    .map(event => event.line)
}

// 人か coordinator の発言の wake。合成の wake（スレッドの状態の知らせなど）とスキルの本文は数えない
function isUtterance(line: unknown): boolean {
  return isRecord(line) && line['type'] === 'user' && line['wake_envelope'] !== undefined && line['isSynthetic'] !== true
}

/**
行の並びを、発言ごとの依頼に分ける。最初の発言より前の行は数えない。発言が無ければ全体を 1 つの依頼にする
*/
export function sessionTurns(lines: readonly unknown[]): unknown[][] {
  const turns: unknown[][] = []
  for (const line of lines) {
    if (isUtterance(line)) turns.push([])
    turns.at(-1)?.push(line)
  }
  return turns.length === 0 ? [[...lines]] : turns
}
