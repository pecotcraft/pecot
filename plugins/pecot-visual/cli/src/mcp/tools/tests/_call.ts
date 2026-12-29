// ハンドラを直接呼ぶテストが共有する、呼び出しの文脈と結果の取り出し。

import { isRecord } from '../../../../tests/_helpers/records.js'
import type { ToolCallContext } from '../../server.js'

export const CALL: ToolCallContext = { signal: new AbortController().signal }

/**
取り消し済みの呼び出し。
*/
export const CANCELLED: ToolCallContext = { signal: AbortSignal.abort() }

export function structuredOf(result: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const structured = result['structuredContent']
  if (!isRecord(structured)) throw new Error('structuredContent が返っていません')
  return structured
}

export function dataOf(result: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return structuredOf(result)
}

export function sentenceOf(result: { readonly content?: unknown }): string {
  const content: unknown = result.content
  const first: unknown = Array.isArray(content) ? content[0] : undefined
  return isRecord(first) && typeof first['text'] === 'string' ? first['text'] : ''
}
