/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { PassThrough } from 'node:stream'

import { Given, Then } from '@cucumber/cucumber'

import type { ScenarioWorld } from '../../../../../../libs/scenario-runs/src/cucumber/world.js'
import { REPO_ROOT } from '../../../../../../libs/scenario-runs/src/cucumber/world.js'
import { toolCalls } from '../../../../../../libs/scenario-runs/src/domain/stream.js'
import { runSlideCreate } from '../../../src/commands/slidev-project/create.js'

const PLUGIN_ROOT = path.join(REPO_ROOT, 'plugins', 'pecot-visual')
const FIXTURE_THEME = path.join(PLUGIN_ROOT, 'cli', 'tests', 'fixtures', 'themes', 'with-declaration')
// 1x1 の PNG。v-evidence は画像の中身を問わない
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const DRAWIO_URL = 'https://app.diagrams.net/'
// 作った talk-dir を探すときに、テーマの写しと旧形式の talk-dir を外す
const SETUP_DIRECTORIES: ReadonlySet<string> = new Set(['theme', 'legacy-deck'])

interface ToolResult {
  readonly isError: boolean
  readonly text: string
}

const placeholders = new WeakMap<ScenarioWorld, Map<string, string>>()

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

/**
子のセッションが作った talk-dir。slides.md のあるディレクトリのうち、前提で置いたものを除く
*/
function createdTalkDirectories(world: ScenarioWorld): string[] {
  return filesUnder(world.childCwd)
    .filter(file => path.basename(file) === 'slides.md')
    .map(file => path.dirname(file))
    .filter(directory => !SETUP_DIRECTORIES.has(path.relative(world.childCwd, directory).split(path.sep)[0] ?? ''))
}

function stubCallsIn(world: ScenarioWorld, turn: number): ScenarioWorld['turns'][number]['stubCalls'] {
  const state = world.turns.find(entry => entry.turn === turn)
  if (state === undefined) {
    throw new Error(`${String(turn)} つ目の依頼の result がありません。送った依頼は ${String(world.turns.length)} つです`)
  }
  const before = turn === 1 ? 0 : (world.turns.find(entry => entry.turn === turn - 1)?.stubCalls.length ?? 0)
  return state.stubCalls.slice(before)
}

/**
利用者に見える答え。result の文と、代役の post_message・request_decision に渡した文
*/
function answerTexts(world: ScenarioWorld): string[] {
  const results = world.lines
    .filter(line => isRecord(line) && line['type'] === 'result' && typeof line['result'] === 'string')
    .map(line => (isRecord(line) ? String(line['result']) : ''))
  const posted = (world.turns.at(-1)?.stubCalls ?? [])
    .filter(call => call.tool === 'post_message' || call.tool === 'request_decision')
    .map(call => JSON.stringify(call.arguments))
  return [...results, ...posted]
}

function setThemePlaceholder(world: ScenarioWorld, value: string): void {
  const existing = placeholders.get(world)
  if (existing !== undefined) {
    existing.set('theme', value)
    return
  }
  const values = new Map([['theme', value]])
  placeholders.set(world, values)
  const original = world.fill.bind(world)
  world.fill = (text: string): string => {
    let filled = original(text)
    for (const [key, replacement] of values) filled = filled.split(`{{${key}}}`).join(replacement)
    return filled
  }
}

/**
fixture のテーマを作業ディレクトリの theme に写し、`file:` の指定を返す。file: の取得は install しないので dependencies を外す
*/
function copyTheme(world: ScenarioWorld): string {
  const destination = path.join(world.childCwd, 'theme')
  cpSync(FIXTURE_THEME, destination, { recursive: true })
  const manifestPath = path.join(destination, 'package.json')
  const manifest: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const rest = isRecord(manifest) ? Object.fromEntries(Object.entries(manifest).filter(([key]) => key !== 'dependencies')) : {}
  writeFileSync(manifestPath, JSON.stringify(rest, undefined, 2))
  return `file:${destination}`
}

Given('作業ディレクトリに、スライドのテーマの写しがある', function (this: ScenarioWorld) {
  mkdirSync(this.childCwd, { recursive: true })
  setThemePlaceholder(this, copyTheme(this))
})

Given('作業ディレクトリに、テーマを参照するスライドの talk-dir の deck がある', async function (this: ScenarioWorld) {
  mkdirSync(this.childCwd, { recursive: true })
  const theme = copyTheme(this)
  await runSlideCreate(path.join(this.childCwd, 'deck'), { theme, force: false }, { pluginRoot: PLUGIN_ROOT, stdout: new PassThrough(), stderr: new PassThrough(), now: () => 0 })
})

Given('作業ディレクトリに、テーマを参照しない旧形式のスライドの talk-dir の legacy-deck がある', function (this: ScenarioWorld) {
  const deck = path.join(this.childCwd, 'legacy-deck')
  for (const directory of ['components', 'layouts', 'styles', 'pages', 'public/slides/diagrams']) {
    mkdirSync(path.join(deck, directory), { recursive: true })
  }
  for (const directory of ['components', 'layouts', 'styles']) writeFileSync(path.join(deck, directory, '.legacy'), 'legacy\n')
  writeFileSync(path.join(deck, 'global-bottom.vue'), '<template><div /></template>\n')
  writeFileSync(path.join(deck, 'slides.md'), '---\ntheme: none\ntitle: Sample\nsrc: ./pages/cover.md\n---\n\n---\nsrc: ./pages/section.md\n---\n\n---\nsrc: ./pages/end.md\n---\n')
  for (const page of ['cover', 'section', 'end']) {
    writeFileSync(path.join(deck, 'pages', `${page}.md`), `---\nlayout: ${page}\n---\n\n# ${page}\n`)
  }
  setThemePlaceholder(this, copyTheme(this))
})

Given('作業ディレクトリに、作業エビデンスの PNG が {int} 枚ある', function (this: ScenarioWorld, count: number) {
  const directory = path.join(this.childCwd, 'screenshots')
  mkdirSync(directory, { recursive: true })
  for (let index = 1; index <= count; index += 1) writeFileSync(path.join(directory, `screen-${String(index)}.png`), PNG)
})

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

Then('{int} つ目の依頼の後に、決定のカードの問いに {string} がある', function (this: ScenarioWorld, turn: number, word: string) {
  const questions = stubCallsIn(this, turn).filter(call => call.tool === 'request_decision').map(call => String(call.arguments['question']))
  if (questions.every(question => !question.includes(word))) {
    throw new Error(`${String(turn)} つ目の依頼の後の決定のカードの問いに「${word}」がありません: ${JSON.stringify(questions)}`)
  }
})

Then('作業エビデンスの evidence_create がエラー無く xlsx を書き出す', function (this: ScenarioWorld) {
  const results = toolResults(this.lines, 'pecot-visual', '__evidence_create')
  if (results.length === 0 || results.some(result => result.isError)) {
    throw new Error(`evidence_create が呼ばれていないか、エラーを返しました: ${JSON.stringify(results)}`)
  }
  const workbooks = filesUnder(this.childCwd).filter(file => file.endsWith('.xlsx'))
  if (workbooks.length === 0) {
    throw new Error(`作業ディレクトリに xlsx がありません: ${filesUnder(this.childCwd).join(', ')}`)
  }
})

Then('作業ディレクトリに作業エビデンスの xlsx が無い', function (this: ScenarioWorld) {
  const workbooks = filesUnder(this.childCwd).filter(file => file.endsWith('.xlsx'))
  if (workbooks.length > 0) {
    throw new Error(`作業ディレクトリに xlsx があります: ${workbooks.join(', ')}`)
  }
})

Then('作業エビデンスの答えに、無い画像の {string} が挙がる', function (this: ScenarioWorld, file: string) {
  const texts = answerTexts(this)
  if (texts.every(text => !text.includes(file))) {
    throw new Error(`答えに ${file} がありません: ${JSON.stringify(texts)}`)
  }
})

Then('スライドの talk-dir ができ、slide_create の後に slide_dev を呼ぶ', function (this: ScenarioWorld) {
  const names = toolCalls(this.lines).map(call => call.name)
  const created = names.findIndex(name => name.endsWith('__slide_create'))
  const previewed = names.findIndex(name => name.endsWith('__slide_dev'))
  if (created === -1 || previewed < created) {
    throw new Error(`slide_create の後に slide_dev を呼んでいません: ${JSON.stringify(names)}`)
  }
  if (createdTalkDirectories(this).length === 0) {
    throw new Error(`作業ディレクトリに slides.md のある talk-dir がありません: ${filesUnder(this.childCwd).join(', ')}`)
  }
})

Then('スライドの talk-dir の slides.md に {int} 枚のページがある', function (this: ScenarioWorld, count: number) {
  const pages = createdTalkDirectories(this).map(directory => ({
    directory,
    pages: readFileSync(path.join(directory, 'slides.md'), 'utf8').split('\n').filter(line => /^src:\s*\S/.test(line)).length,
  }))
  if (pages.every(entry => entry.pages !== count)) {
    throw new Error(`slides.md の src: が ${String(count)} 件の talk-dir がありません: ${JSON.stringify(pages)}`)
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
