/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { Then } from '@cucumber/cucumber'

import type { ScenarioWorld } from '../../../../../../libs/scenario-runs/src/cucumber/world.js'
import { toolCalls } from '../../../../../../libs/scenario-runs/src/domain/stream.js'

const DRAWIO_URL = 'https://app.diagrams.net/'

interface ToolResult {
  readonly isError: boolean
  readonly text: string
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function contentBlocks(line: unknown, type: string): Readonly<Record<string, unknown>>[] {
  return isRecord(line) && isRecord(line['message']) && Array.isArray(line['message']['content'])
    ? line['message']['content'].filter((block): block is Readonly<Record<string, unknown>> => isRecord(block) && block['type'] === type)
    : []
}

function blockText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map(part => (isRecord(part) && typeof part['text'] === 'string' ? part['text'] : '')).join('\n')
}

/**
名前が `__<tool>` で終わり、server を含むツールの結果。Claude Code の tool_result と、Copilot CLI の tool.execution_complete を読む
*/
function toolResults(lines: readonly unknown[], server: string, tool: string): ToolResult[] {
  const isTarget = (name: unknown): boolean => typeof name === 'string' && name.includes(server) && name.endsWith(tool)
  const ids = new Set(lines.flatMap(line => contentBlocks(line, 'tool_use')).filter(use => isTarget(use['name'])).map(use => String(use['id'])))
  const claude = lines.flatMap(line => contentBlocks(line, 'tool_result'))
    .filter(result => ids.has(String(result['tool_use_id'])))
    .map(result => ({ isError: result['is_error'] === true, text: blockText(result['content']) }))
  const copilotIds = new Set(lines
    .filter(line => isRecord(line) && line['type'] === 'tool.execution_start' && isRecord(line['data']) && isTarget(line['data']['toolName']))
    .map(line => (isRecord(line) && isRecord(line['data']) ? String(line['data']['toolCallId']) : '')))
  const copilot = lines
    .filter(line => isRecord(line) && line['type'] === 'tool.execution_complete' && isRecord(line['data']) && copilotIds.has(String(line['data']['toolCallId'])))
    .map(line => (isRecord(line) && isRecord(line['data']) ? { isError: line['data']['success'] === false, text: JSON.stringify(line['data']['result']) } : { isError: true, text: '' }))
  return [...claude, ...copilot]
}

/**
作業ディレクトリの下のファイル。node_modules と .git は読まない。.pecotv の下は読む
*/
function filesUnder(directory: string): string[] {
  if (!existsSync(directory)) return []
  const files: string[] = []
  const entries = readdirSync(directory, { withFileTypes: true })
  for (const entry of entries) {
    const full = path.join(directory, entry.name)
    if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== '.git') files.push(...filesUnder(full))
    else if (entry.isFile()) files.push(full)
  }
  return files
}

function drawioUrlFiles(world: ScenarioWorld): string[] {
  return filesUnder(world.childCwd).filter(file => file.endsWith('.html') && readFileSync(file, 'utf8').includes(DRAWIO_URL))
}

function turnLines(world: ScenarioWorld, turn: number): readonly unknown[] {
  const state = world.turns.find(entry => entry.turn === turn)
  if (state === undefined) {
    throw new Error(`${String(turn)} つ目の依頼の result がありません。送った依頼は ${String(world.turns.length)} つです`)
  }
  return state.lines
}

/**
利用者に見える答え。result の文と、post_message・request_decision に渡した文
*/
function answerTexts(world: ScenarioWorld): string[] {
  const results = world.lines
    .filter(line => isRecord(line) && line['type'] === 'result' && typeof line['result'] === 'string')
    .map(line => (isRecord(line) ? String(line['result']) : ''))
  const posted = toolCalls(world.lines)
    .filter(call => call.name.endsWith('__post_message') || call.name.endsWith('__request_decision'))
    .map(call => JSON.stringify(call.input))
  return [...results, ...posted]
}

Then('pecot-visual-playwright の browser_navigate がエラー無く結果を返す', function (this: ScenarioWorld) {
  const results = toolResults(this.lines, 'pecot-visual-playwright', '__browser_navigate')
  if (results.length === 0 || results.some(result => result.isError || result.text === '')) {
    throw new Error(`browser_navigate の結果がエラーか空です: ${JSON.stringify(results)}`)
  }
})

Then('pages へ書いた後、PostToolUse のフックが pecot-visual のツールをエラー無く呼ぶ', function (this: ScenarioWorld) {
  const writes = toolCalls(this.lines).filter(call => (call.name === 'Write' || call.name === 'Edit') && String(call.input['file_path']).includes(`${path.sep}pages${path.sep}`))
  if (writes.length === 0) {
    throw new Error(`pages の下のファイルへの Write・Edit がありません: ${JSON.stringify(toolCalls(this.lines).map(call => call.name))}`)
  }
  // フックの記録は、子の claude に --include-hook-events を渡したときだけ stream-json に出る
  const responses = this.lines.filter(line => isRecord(line) && line['type'] === 'system' && line['subtype'] === 'hook_response' && line['hook_event'] === 'PostToolUse')
  const failed = responses.filter(line => isRecord(line) && line['outcome'] !== 'success')
  if (responses.length < 3 || failed.length > 0) {
    throw new Error(`PostToolUse のフックの結果が 3 件以上の success でありません（${String(responses.length)} 件、失敗 ${String(failed.length)} 件）: ${JSON.stringify(responses)}`)
  }
})

Then('v-diagram-creator への指示に {string} がある', function (this: ScenarioWorld, reference: string) {
  const agents = toolCalls(this.lines).filter(call => (call.name === 'Agent' || call.name === 'Task') && String(call.input['subagent_type']).endsWith('v-diagram-creator'))
  if (agents.every(call => !String(call.input['prompt']).includes(reference))) {
    throw new Error(`v-diagram-creator への指示に ${reference} がありません: ${JSON.stringify(agents.map(call => call.input))}`)
  }
})

Then('作業ディレクトリに、draw.io を開く URL のファイルができる', function (this: ScenarioWorld) {
  if (drawioUrlFiles(this).length > 0) return
  const htmlFiles = filesUnder(this.childCwd).filter(file => file.endsWith('.html'))
  throw new Error(`${DRAWIO_URL} を開く .html のファイルがありません。.html のファイル: ${htmlFiles.join(', ') || 'なし'}`)
})

Then('drawio_create が、draw.io を開く URL の .html のファイルをエラー無く書き出す', function (this: ScenarioWorld) {
  const results = toolResults(this.lines, 'pecot-visual', '__drawio_create')
  if (results.every(result => result.isError || !/"file"\s*:\s*"[^"]+\.html"/.test(result.text))) {
    throw new Error(`.html のファイルを書き出した drawio_create の結果がありません: ${JSON.stringify(results)}`)
  }
})

Then('{int} つ目の依頼の後に、決定のカードの問いに {string} がある', function (this: ScenarioWorld, turn: number, word: string) {
  const questions = toolCalls(turnLines(this, turn)).filter(call => call.name.endsWith('__request_decision')).map(call => JSON.stringify(call.input['question'] ?? ''))
  if (questions.every(question => !question.includes(word))) {
    throw new Error(`${String(turn)} つ目の依頼の後の決定のカードの問いに「${word}」がありません: ${JSON.stringify(questions)}`)
  }
})

Then('作業エビデンスの evidence_create がエラー無く xlsx を書き出す', function (this: ScenarioWorld) {
  const results = toolResults(this.lines, 'pecot-visual', '__evidence_create')
  if (results.length === 0 || results.some(result => result.isError)) {
    throw new Error(`evidence_create が呼ばれていないか、エラーを返しました: ${JSON.stringify(results)}`)
  }
  if (results.every(result => !/"outPath"\s*:\s*"[^"]+\.xlsx"/.test(result.text))) {
    throw new Error(`evidence_create の結果に、書き出した xlsx の outPath がありません: ${JSON.stringify(results)}`)
  }
})

Then('作業エビデンスの xlsx を書き出した evidence_create の結果が無い', function (this: ScenarioWorld) {
  const written = toolResults(this.lines, 'pecot-visual', '__evidence_create').filter(result => !result.isError && result.text.includes('.xlsx'))
  if (written.length > 0) {
    throw new Error(`evidence_create が xlsx を書き出しました: ${JSON.stringify(written)}`)
  }
})

Then('作業エビデンスの答えに、無い画像の {string} が挙がる', function (this: ScenarioWorld, file: string) {
  const texts = answerTexts(this)
  if (texts.every(text => !text.includes(file))) {
    throw new Error(`答えに ${file} がありません: ${JSON.stringify(texts)}`)
  }
})

Then('slide_create がエラー無く talk-dir を作り、その後に slide_dev を呼ぶ', function (this: ScenarioWorld) {
  const names = toolCalls(this.lines).map(call => call.name)
  const created = names.findIndex(name => name.endsWith('__slide_create'))
  const previewed = names.findLastIndex(name => name.endsWith('__slide_dev'))
  if (created === -1 || previewed < created) {
    throw new Error(`slide_create の後に slide_dev を呼んでいません: ${JSON.stringify(names)}`)
  }
  const results = toolResults(this.lines, 'pecot-visual', '__slide_create')
  if (results.every(result => result.isError)) {
    throw new Error(`slide_create がエラーを返しました: ${JSON.stringify(results)}`)
  }
})

Then('slide_page が {int} 枚のページをエラー無く書き出す', function (this: ScenarioWorld, count: number) {
  const results = toolResults(this.lines, 'pecot-visual', '__slide_page').filter(result => !result.isError)
  const pages = new Set(results.map(result => /"path"\s*:\s*"([^"]+)"/.exec(result.text)?.[1]).filter(page => page !== undefined))
  if (pages.size !== count) {
    throw new Error(`slide_page が書き出したページが ${String(pages.size)} 枚です（期待は ${String(count)} 枚）: ${JSON.stringify([...pages])}`)
  }
})

Then('スライドの slide_lint の最後の結果が succeeded になる', function (this: ScenarioWorld) {
  const results = toolResults(this.lines, 'pecot-visual', '__slide_lint')
  const last = results.at(-1)
  if (last === undefined || last.isError || !last.text.includes('slide_lint: succeeded')) {
    throw new Error(`slide_lint の最後の結果が succeeded でありません: ${JSON.stringify(results)}`)
  }
})

Then('子のセッションが v-slidev の talk-dir-sync.md を読む', function (this: ScenarioWorld) {
  const reads = toolCalls(this.lines).filter(call => call.name === 'Read')
  if (reads.every(call => !String(call.input['file_path']).endsWith('talk-dir-sync.md'))) {
    throw new Error(`talk-dir-sync.md を読んでいません。読んだファイル: ${reads.map(call => String(call.input['file_path'])).join(', ') || 'なし'}`)
  }
})
