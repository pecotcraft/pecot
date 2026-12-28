/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- SDK の mutable な型を使う */

import { expect } from 'vitest'

import type { CallToolResult } from '@modelcontextprotocol/server'
import type { ToolCallContext, ToolDefinition } from '../../src/mcp/server.js'
import { outputSchemaIssues } from '../../src/mcp/tests/_client.js'
import { isRecord } from './records.js'

/**
キャンセル済みの tools/call の呼び出し文脈。SSO のハンドラは使わないが、SDK は 2 引数で呼ぶ。
*/
export const ABORTED_CONTEXT: ToolCallContext = { signal: AbortSignal.abort() }

export function toolOf(tools: readonly ToolDefinition[], name: string): ToolDefinition {
  const found = tools.find(tool => tool.name === name)
  if (found === undefined) throw new Error(`${name} が組み立てられていない`)
  return found
}

export function dataOf(result: Readonly<CallToolResult>): Record<string, unknown> {
  const structured = result.structuredContent
  if (!isRecord(structured)) throw new Error('structuredContent が無い')
  return structured
}

/**
structuredContent をツールの outputSchema で parse する。SDK は失敗の結果を検証しないので、失敗もここで見る。
*/
export async function expectDeclared(tool: ToolDefinition, result: Readonly<CallToolResult>): Promise<void> {
  expect(await outputSchemaIssues(tool, result.structuredContent)).toEqual([])
}

/**
content の 1 つ目の text（成功の文か失敗の detail）。
*/
export function sentenceOf(result: Readonly<CallToolResult>): string {
  const [first] = result.content
  return first?.type === 'text' ? first.text : ''
}
