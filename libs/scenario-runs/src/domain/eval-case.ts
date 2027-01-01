import path from 'node:path'

import type { EvalOutcome } from './eval-output.js'
import type { EvalSummary, Result } from './record.js'

// score は実行ごとの grader の通過の割合を 3 回で平均した値。1 は 3 回とも、すべての grader の合格に当たる
export const EVAL_THRESHOLD = 1
export const EVAL_RUNS = 3
// 子と judge のモデル。別名はモデルの更新で指す先が変わるので、版まで固定する
export const EVAL_MODEL = 'claude-sonnet-5-5'
// 1 回の claude plugin eval の費用の上限（米ドル）
export const EVAL_MAX_COST_USD = 5

/**
claude plugin eval の結果の合否
*/
export function evalResult(outcome: EvalOutcome): Result {
  return outcome.passRate >= EVAL_THRESHOLD ? 'passed' : 'failed'
}

/**
記録の eval の欄
*/
export function evalSummary(outcome: EvalOutcome, previousPassRate: number | null): EvalSummary {
  return { runs: outcome.runs, pass_rate: outcome.passRate, threshold: EVAL_THRESHOLD, previous_pass_rate: previousPassRate }
}

const PECOT_WORKFLOW_TOOLS: readonly string[] = [
  'project_list',
  'project_get',
  'project_check',
  'project_activate',
  'branch_check',
  'session_start',
  'session_show',
  'session_finish',
  'issue_check',
  'issue_judge',
  'pr_check',
  'pr_restack',
  'pr_wait',
  'pr_attachment_render',
  'pr_attachment_create',
  'release_check',
  'workflow_install',
  'workflow_doctor',
  'worktree_init',
  'worktree_add',
  'worktree_link',
  'worktree_remove',
]

// slide_dev はプレビューのサーバを常駐させるので許さない
const PECOT_VISUAL_TOOLS: readonly string[] = [
  'drawio_create',
  'drawio_export',
  'drawio_search',
  'evidence_create',
  'slide_create',
  'slide_theme',
  'slide_page',
  'slide_lint',
  'slide_sync',
]

const GIT_COMMANDS: readonly string[] = [
  'status', 'log', 'diff', 'show', 'branch', 'rev-parse', 'fetch', 'pull', 'checkout', 'switch',
  'add', 'commit', 'rebase', 'merge', 'stash', 'reset', 'restore', 'rm', 'worktree',
  'remote -v', 'remote get-url', 'push origin', 'push -u origin',
]

// push は origin（scaffold の手元の bare リポ）にだけ許す。リモートの URL は書き換えさせない
const ALLOWED_TOOLS: ReadonlyMap<string, readonly string[]> = new Map([
  ['pecot-workflow', [
    'Write',
    'Edit',
    // pecot-template:// の resource を読むために要る
    'ReadMcpResourceTool',
    'ListMcpResourcesTool',
    ...GIT_COMMANDS.map(command => `Bash(git ${command} *)`),
    // スキルの allowed-tools は eval の許可を広げないので、node のテストを名指しで許す
    'Bash(node --test *)',
    ...PECOT_WORKFLOW_TOOLS.map(tool => `mcp__plugin_pecot-w_pecot-workflow__${tool}`),
  ]],
  ['pecot-visual', [
    'Write',
    'Edit',
    // v-evidence が出力先を作る
    'Bash(mkdir *)',
    ...PECOT_VISUAL_TOOLS.map(tool => `mcp__plugin_pecot-v_pecot-visual__${tool}`),
  ]],
])

export interface ExecutionLimits {
  readonly maxTurns: number
  readonly timeoutSeconds: number
}

const DEFAULT_LIMITS: ExecutionLimits = { maxTurns: 60, timeoutSeconds: 1200 }

// 図を描いて PNG を確かめながら直し、テーマを install する pecot-visual は、claude plugin eval の上限まで許す
const EXECUTION_LIMITS: ReadonlyMap<string, ExecutionLimits> = new Map([
  ['pecot-visual', { maxTurns: 200, timeoutSeconds: 3600 }],
])

/**
prompt.md の max_turns と timeout_seconds に書く、プラグインごとの上限
*/
export function executionLimits(plugin: string): ExecutionLimits {
  return EXECUTION_LIMITS.get(plugin) ?? DEFAULT_LIMITS
}

/**
claude plugin eval の --allow-tools に渡すツール。決まっていないプラグインは空
*/
export function allowedTools(plugin: string): readonly string[] {
  return ALLOWED_TOOLS.get(plugin) ?? []
}

export interface Outcome {
  /**
  Then の文
  */
  readonly text: string
  readonly docString?: string | undefined
}

export interface Scaffold {
  /**
  ケースのディレクトリに置くファイルの名前の元。Given の step が決める
  */
  readonly name: string
  readonly script: string
}

export interface CaseMock {
  readonly server: string
  readonly tool: string
  readonly content: string
}

/**
前のやりとりの 1 つの発言。case.yaml の context.history_file の transcript に写す
*/
export interface HistoryTurn {
  readonly role: 'user' | 'assistant'
  readonly text: string
  /**
  利用者の発言が /<プラグイン>:<スキル> で読み込むスキル
  */
  readonly skill?: { readonly name: string, readonly args: string }
  /**
  Claude の発言の後に呼び出した、サブエージェントで実行するスキル
  */
  readonly fork?: HistoryFork
  /**
  Claude の発言の後に表示した決定のカード
  */
  readonly card?: HistoryCard
}

export interface HistoryFork {
  readonly name: string
  readonly args: string
  readonly result: string
}

export interface HistoryCard {
  readonly question: string
  readonly options: readonly { readonly label: string, readonly consequence: string }[]
}

/**
前のやりとりで読み込むスキルの置き場所と、frontmatter を除いた SKILL.md の本文
*/
export interface HistorySkill {
  readonly directory: string
  readonly body: string
}

export interface EvalCaseInput {
  readonly name: string
  readonly request: string
  /**
  Given の文。llm の grader の前提に添える
  */
  readonly givens: readonly string[]
  readonly outcomes: readonly Outcome[]
  readonly scaffolds: readonly Scaffold[]
  readonly mocks: readonly CaseMock[]
  /**
  子のセッションのシステムプロンプトに足す文
  */
  readonly systemPrompts?: readonly string[]
  readonly limits?: ExecutionLimits
  /**
  依頼の前のやりとり。依頼は、その次の利用者の発言になる
  */
  readonly history?: readonly HistoryTurn[]
  /**
  前のやりとりで読み込むスキル。キーは `<プラグイン>:<スキル>`
  */
  readonly historySkills?: ReadonlyMap<string, HistorySkill>
}

function quoted(value: string): string {
  // JSON の文字列は YAML の二重引用符の文字列としても読める。claude plugin eval は frontmatter の終わりを値の中の --- でも探すので、- を escape する
  return JSON.stringify(value).replaceAll(/-{3,}/g, run => String.raw`\u002d`.repeat(run.length))
}

function escapeRegExp(text: string): string {
  return text.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`)
}

function frontmatter(entries: readonly (readonly [string, string | number])[]): string {
  return ['---', ...entries.map(([key, value]) => `${key}: ${typeof value === 'number' ? String(value) : quoted(value)}`), '---', ''].join('\n')
}

function llmGrader(outcome: Outcome, input: EvalCaseInput): string {
  const request = input.request.split('\n').map(line => `> ${line}`).join('\n')
  const givens = input.givens.map(given => `- ${given}`).join('\n')
  return [
    frontmatter([['type', 'llm'], ['arm', 'both']]),
    '利用者は次の依頼を送りました。',
    '',
    request,
    '',
    ...(givens === '' ? [] : ['依頼の前提は次のとおりです。', '', givens, '']),
    '次を満たせば PASS、満たさなければ FAIL です。',
    '',
    outcome.text,
    '',
  ].join('\n')
}

// doc string の grader は、frontmatter の arm だけを both に替えて、そのまま使う
function verbatimGrader(documentString: string): string {
  const lines = documentString.split('\n')
  const end = lines[0] === '---' ? lines.indexOf('---', 1) : -1
  if (end === -1) return `${frontmatter([['type', 'llm'], ['arm', 'both']])}\n${documentString}\n`
  const header = lines.slice(1, end).filter(line => !/^arm\s*:/.test(line))
  return `${['---', ...header, 'arm: both', ...lines.slice(end)].join('\n')}\n`
}

const TOOL_ORDER = /^(?:子のセッションが )?(\S+) を (\S+) より前に呼び出す$/
const TOOL_NOT_USED = /^(?:子のセッションが )?(\S+) を呼び出さない$/
const SKILL_USED = /^(?:子のセッションが )?(\S+) スキルを呼び出す$/
const CARD_QUESTION = /^決定のカードの問いが「(.+)」になる$/
const ANSWERS_WITHOUT_ERROR = /^子のセッションがエラー無く答える$/
// trace の result の行が、エラー無く終わったことを示す。キーの順に頼らない
const RESULT_SUCCESS = String.raw`^(?=[^\n]*"type":"result")(?=[^\n]*"is_error":false)(?=[^\n]*"subtype":"success")`

/**
Then の文と doc string から、grader のファイルの中身を作る。決まった形の文は機械的に採点する grader に、ほかは llm の grader にする
*/
export function graderFile(outcome: Outcome, input: EvalCaseInput): string {
  if (outcome.docString !== undefined) return verbatimGrader(outcome.docString)
  const order = TOOL_ORDER.exec(outcome.text)
  if (order?.[1] !== undefined && order[2] !== undefined) {
    return frontmatter([['type', 'tool_order'], ['arm', 'both'], ['before', order[1]], ['after', order[2]]])
  }
  const notUsed = TOOL_NOT_USED.exec(outcome.text)
  if (notUsed?.[1] !== undefined) {
    return frontmatter([['type', 'tool_used'], ['arm', 'both'], ['tool', notUsed[1]], ['min', 0], ['max', 0]])
  }
  const skill = SKILL_USED.exec(outcome.text)
  if (skill?.[1] !== undefined) {
    const inputMatch = String.raw`"skill"\s*:\s*"(?:[\w-]+:)?${escapeRegExp(skill[1])}"`
    return frontmatter([['type', 'tool_used'], ['arm', 'both'], ['tool', 'Skill'], ['input_match', inputMatch]])
  }
  if (ANSWERS_WITHOUT_ERROR.test(outcome.text)) {
    return frontmatter([['type', 'regex'], ['arm', 'both'], ['target', 'trace'], ['flags', 'm'], ['pattern', RESULT_SUCCESS]])
  }
  const question = CARD_QUESTION.exec(outcome.text)
  return question?.[1] === undefined
    ? llmGrader(outcome, input)
    : frontmatter([['type', 'regex'], ['arm', 'both'], ['target', 'mock_calls'], ['pattern', escapeRegExp(question[1])]])
}

function scaffoldFile(index: number, scaffold: Scaffold): string {
  return path.posix.join('scaffold', `${String(index + 1)}-${scaffold.name}.sh`)
}

const HISTORY_FILE = 'history.jsonl'

// uuid は発言の順から作り、実行ごとの中身をそろえる
function historyUuid(index: number): string {
  return `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`
}

/**
前のやりとりを、Claude Code のセッションの transcript の形の JSONL にする
*/
export function historyTranscript(turns: readonly HistoryTurn[], skills: ReadonlyMap<string, HistorySkill> = new Map()): string {
  const sessionId = '00000000-0000-4000-8000-000000000000'
  const entries: { type: HistoryTurn['role'], content: unknown, isMeta?: boolean }[] = []
  for (const turn of turns) {
    entries.push({ type: turn.role, content: turn.role === 'user' ? turn.text : [{ type: 'text', text: turn.text }] })
    // 呼び出しの無いまま「レビューしました」と書くと、子がレビューをやり直す
    if (turn.fork !== undefined) {
      const id = `toolu_history_${String(entries.length)}`
      entries.push(
        { type: 'assistant', content: [{ type: 'tool_use', id, name: 'Skill', input: { skill: turn.fork.name, args: turn.fork.args } }] },
        { type: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: `Skill "${turn.fork.name}" completed (forked execution).\n\nResult:\n${turn.fork.result}` }] },
      )
    }
    // カードを文で書くと、子がツールを呼び出さずに、カードを文で返信する
    if (turn.card !== undefined) {
      const id = `toolu_history_${String(entries.length)}`
      entries.push(
        { type: 'assistant', content: [{ type: 'tool_use', id, name: 'mcp__thread__request_decision', input: { ...turn.card, recommended: 0 } }] },
        { type: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'Card posted in this thread. The choice reaches you later as a new message. End the turn and wait for it.' }] },
      )
    }
    if (turn.skill === undefined) continue
    const skill = skills.get(turn.skill.name)
    if (skill === undefined) throw new Error(`前のやりとりで読み込むスキル ${turn.skill.name} が、読み込んだプラグインにありません`)
    // Skill の呼び出しで読み込んだときの transcript と同じ形にする
    const id = `toolu_history_${String(entries.length)}`
    const argumentsLine = turn.skill.args === '' ? '' : `\n\nARGUMENTS: ${turn.skill.args}`
    entries.push(
      { type: 'assistant', content: [{ type: 'tool_use', id, name: 'Skill', input: { skill: turn.skill.name, ...(turn.skill.args !== '' && { args: turn.skill.args }) } }] },
      { type: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: `Launching skill: ${turn.skill.name}` }] },
      { type: 'user', isMeta: true, content: [{ type: 'text', text: `Base directory for this skill: ${skill.directory}\n\n${skill.body.trimEnd()}${argumentsLine}` }] },
    )
  }
  return entries.map((entry, index) => `${JSON.stringify({
    // eslint-disable-next-line unicorn/no-null -- transcript の最初の発言は、親を null で示す
    parentUuid: index === 0 ? null : historyUuid(index - 1),
    isSidechain: false,
    type: entry.type,
    ...(entry.isMeta === true && { isMeta: true }),
    message: { role: entry.type, content: entry.content },
    uuid: historyUuid(index),
    timestamp: new Date(Date.UTC(2026, 11, 1, 0, 0, index)).toISOString(),
    sessionId,
  })}\n`).join('')
}

/**
claude plugin eval の 1 つのケースのディレクトリのファイル。キーはケースのディレクトリからのパス
*/
export function evalCaseFiles(input: EvalCaseInput): Map<string, string> {
  const systemPrompt = (input.systemPrompts ?? []).join('\n\n')
  const appended = systemPrompt === '' ? [] : [`append_system_prompt: ${quoted(systemPrompt)}`]
  const { maxTurns, timeoutSeconds } = input.limits ?? DEFAULT_LIMITS
  const prompt = ['---', `max_turns: ${String(maxTurns)}`, `timeout_seconds: ${String(timeoutSeconds)}`, 'allowed_tools: [Read, Glob, Grep, Skill]', ...appended, '---', '', input.request, ''].join('\n')
  const files = new Map<string, string>([['prompt.md', prompt]])
  const caseYaml = [`schema_version: "1.1"`, `name: ${quoted(input.name)}`]
  const history = input.history ?? []
  const context: string[] = []
  if (input.scaffolds.length > 0) {
    context.push('  scaffold_script: setup.sh')
    const sources = input.scaffolds.map((scaffold, index) => `source "$(dirname "$0")/${scaffoldFile(index, scaffold)}"`)
    files.set('setup.sh', ['#!/usr/bin/env bash', 'set -euo pipefail', ...sources, ''].join('\n'))
    for (const [index, scaffold] of input.scaffolds.entries()) files.set(scaffoldFile(index, scaffold), scaffold.script)
  }
  if (history.length > 0) {
    context.push(`  history_file: ${HISTORY_FILE}`)
    files.set(HISTORY_FILE, historyTranscript(history, input.historySkills))
  }
  if (context.length > 0) caseYaml.push('context:', ...context)
  files.set('case.yaml', `${caseYaml.join('\n')}\n`)
  for (const [index, outcome] of input.outcomes.entries()) files.set(`graders/then-${String(index + 1)}.md`, graderFile(outcome, input))
  for (const mock of input.mocks) files.set(path.posix.join('mocks', mock.server, `${mock.tool}.md`), mock.content.endsWith('\n') ? mock.content : `${mock.content}\n`)
  return files
}
