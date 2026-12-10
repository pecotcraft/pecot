import path from 'node:path'

// score は実行ごとの grader の通過の割合を 3 回で平均した値。Then が 1 つなら、3 回のうち 2 回の通過に当たる
export const EVAL_THRESHOLD = 0.66
export const EVAL_RUNS = 3

const PECOT_WORKFLOW_TOOLS: readonly string[] = [
  'project_list',
  'project_get',
  'board_show',
  'board_check',
  'branch_check',
  'session_start',
  'session_show',
  'issue_check',
  'issue_dependency_check',
  'issue_comment_check',
  'pr_check',
]

// slide_dev はプレビューのサーバを常駐させるので許さない
const PECOT_VISUAL_TOOLS: readonly string[] = [
  'drawio_create',
  'evidence_create',
  'slide_create',
  'slide_theme',
  'slide_page',
  'slide_lint',
  'slide_sync',
  'runtime_setup',
]

// 子に許すツールはシナリオが使うものだけにする。git の push と、git を書き換える pecot のツールは許さない
const ALLOWED_TOOLS: ReadonlyMap<string, readonly string[]> = new Map([
  ['pecot-workflow', [
    'Write',
    'Edit',
    // pecot-template:// の resource を読むために要る
    'ReadMcpResourceTool',
    'ListMcpResourcesTool',
    ...['status', 'log', 'diff', 'branch', 'rev-parse', 'fetch', 'checkout', 'switch'].map(command => `Bash(git ${command} *)`),
    ...PECOT_WORKFLOW_TOOLS.map(tool => `mcp__plugin_pecot-w_pecot-workflow__${tool}`),
  ]],
  ['pecot-visual', [
    'Write',
    'Edit',
    // v-evidence が出力先を作り、v-diagram-creator がアイコンの一覧を読む
    'Bash(mkdir *)',
    'Bash(ls *)',
    ...PECOT_VISUAL_TOOLS.map(tool => `mcp__plugin_pecot-v_pecot-visual__${tool}`),
  ]],
])

export interface ExecutionLimits {
  readonly maxTurns: number
  readonly timeoutSeconds: number
}

const DEFAULT_LIMITS: ExecutionLimits = { maxTurns: 60, timeoutSeconds: 1200 }

// サブエージェントを並列に起こして図を描き、テーマを install する pecot-visual は、claude plugin eval の上限まで許す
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
  if (input.scaffolds.length > 0) {
    caseYaml.push('context:', '  scaffold_script: setup.sh')
    const sources = input.scaffolds.map((scaffold, index) => `source "$(dirname "$0")/${scaffoldFile(index, scaffold)}"`)
    files.set('setup.sh', ['#!/usr/bin/env bash', 'set -euo pipefail', ...sources, ''].join('\n'))
    for (const [index, scaffold] of input.scaffolds.entries()) files.set(scaffoldFile(index, scaffold), scaffold.script)
  }
  files.set('case.yaml', `${caseYaml.join('\n')}\n`)
  for (const [index, outcome] of input.outcomes.entries()) files.set(`graders/then-${String(index + 1)}.md`, graderFile(outcome, input))
  for (const mock of input.mocks) files.set(path.posix.join('mocks', mock.server, `${mock.tool}.md`), mock.content.endsWith('\n') ? mock.content : `${mock.content}\n`)
  return files
}
