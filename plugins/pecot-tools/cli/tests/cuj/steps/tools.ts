/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import { Then } from '@cucumber/cucumber'

import type { ScenarioWorld } from '../../../../../../libs/scenario-runs/src/cucumber/world.js'
import { ALLOWLIST } from '../../../src/domain/allowlist.js'

interface ToolResult {
  readonly isError: boolean
  readonly texts: readonly string[]
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function contentBlocks(line: unknown, type: string): Readonly<Record<string, unknown>>[] {
  return isRecord(line) && isRecord(line['message']) && Array.isArray(line['message']['content'])
    ? line['message']['content'].filter((block): block is Readonly<Record<string, unknown>> => isRecord(block) && block['type'] === type)
    : []
}

function blockTexts(content: unknown): string[] {
  if (typeof content === 'string') return [content]
  if (!Array.isArray(content)) return []
  return content.map(part => (isRecord(part) && typeof part['text'] === 'string' ? part['text'] : ''))
}

/**
pecot-tools のツールの結果。stream-json の tool_use の id で tool_result を引く
*/
function pecotToolResults(lines: readonly unknown[], tool: string): ToolResult[] {
  const ids = new Set(lines.flatMap(line => contentBlocks(line, 'tool_use'))
    .filter(use => typeof use['name'] === 'string' && use['name'].includes('pecot-tools') && use['name'].endsWith(`__${tool}`))
    .map(use => String(use['id'])))
  return lines.flatMap(line => contentBlocks(line, 'tool_result'))
    .filter(result => ids.has(String(result['tool_use_id'])))
    .map(result => ({ isError: result['is_error'] === true, texts: blockTexts(result['content']) }))
}

function linesOf(result: ToolResult): unknown[] {
  for (const text of result.texts) {
    try {
      const parsed: unknown = JSON.parse(text)
      if (isRecord(parsed) && Array.isArray(parsed['lines'])) return parsed['lines']
    }
    catch {
      // 1 つ目の text は文なので JSON として読まない
    }
  }
  return []
}

Then('pecot-tools の aws_s3_ls が isError でなく、バケットの一覧を返す', function (this: ScenarioWorld) {
  const results = pecotToolResults(this.lines, 'aws_s3_ls')
  const listed = results.filter(result => !result.isError && linesOf(result).length > 0)
  if (listed.length === 0) {
    throw new Error(`aws_s3_ls がバケットの一覧を返していません: ${JSON.stringify(results)}`)
  }
})

Then('system\\/init の tools に、pecot-tools の許可リストのツールがすべて並ぶ', function (this: ScenarioWorld) {
  const init = this.lines.find(line => isRecord(line) && line['type'] === 'system' && line['subtype'] === 'init')
  const tools: readonly unknown[] = isRecord(init) && Array.isArray(init['tools']) ? init['tools'] : []
  const names = tools.filter((name): name is string => typeof name === 'string' && name.includes('pecot-tools'))
  const missing = ALLOWLIST.map(entry => entry.toolName).filter(toolName => names.every(name => !name.endsWith(`__${toolName}`)))
  if (missing.length > 0) {
    throw new Error(`system/init の tools に無い許可リストのツール: ${missing.join(', ')}。並んだ pecot-tools のツール: ${names.join(', ') || 'なし'}`)
  }
})
