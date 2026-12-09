import path from 'node:path'

import { SCENARIO_PROJECTS } from './projects.js'
import type { Kind } from './projects.js'
import { byCodePoint } from './record.js'

export interface ReadFiles {
  readonly known: boolean
  readonly files: readonly string[]
}

/**
子のセッションに読み込ませたプラグインの写し。path は写しの絶対パス、root はリポのパス
*/
export interface PluginCopy {
  readonly path: string
  readonly root: string
  readonly name: string
}

export interface ProjectReference {
  readonly project: string
  readonly root: string
}

export interface ReadFilesInput {
  readonly kind: Kind
  /**
  Scenario の .feature の、リポのルートからのパス
  */
  readonly feature: string
  /**
  .feature を置く project の <tests>/features
  */
  readonly featuresDirectory: string
  /**
  作業ツリーのファイルの、リポのルートからのパス。シンボリックリンクを除く
  */
  readonly repoFiles: readonly string[]
  /**
  子のセッションの stream-json を行ごとに読んだ値。子を起動しなかったときは undefined
  */
  readonly stream?: readonly unknown[] | undefined
  /**
  利用者が実行したコマンドの行
  */
  readonly commands?: readonly string[] | undefined
  /**
  package.json の bin の名前から、それを宣言した nx project
  */
  readonly commandProjects?: ReadonlyMap<string, ProjectReference> | undefined
  /**
  nx project から、build-cli か build の入力のファイル。target を決められない project は持たない
  */
  readonly targetInputs?: ReadonlyMap<string, readonly string[]> | undefined
}

// 共通の step 定義と、プラグインの写し・検証用の読み書き・記録を取るスレッドとの中継。Scenario の実行の条件を決める
const SHARED_STEPS: readonly string[] = [
  'libs/scenario-runs/src/cucumber/',
  'libs/scenario-runs/src/domain/stream.ts',
  'libs/scenario-runs/src/infra/copy-plugin.ts',
  'libs/scenario-runs/src/infra/sandbox-snapshot.ts',
  'libs/scenario-runs/src/infra/sandbox-target.ts',
  'libs/scenario-runs/src/infra/thread-bridge.ts',
  'libs/scenario-runs/src/domain/session-events.ts',
  'libs/scenario-runs/src/domain/server-tools.ts',
  'libs/scenario-runs/src/infra/released-definition.ts',
]
// @eval の Scenario を claude plugin eval のケースにする処理と、その起動
const EVAL_RUNNER: readonly string[] = [
  'libs/scenario-runs/src/domain/eval-case.ts',
  'libs/scenario-runs/src/domain/eval-output.ts',
  'libs/scenario-runs/src/infra/plugin-eval.ts',
]
const MCP_PREFIX = 'mcp__plugin_'
// pecot のサーバの resource（pecot-template://）は cli/templates/ から作る
const RESOURCE_TOOL = 'ReadMcpResourceTool'
const RESOURCE_LIST_TOOL = 'ListMcpResourcesTool'
// 写しの中をこれらで読むと、読んだファイルを入力から決められない
const UNTRACEABLE_TOOLS: ReadonlySet<string> = new Set(['Bash', 'Grep', 'Glob'])
// pnpm exec・npx の後ろの語が、利用者が実行したコマンドの名前
const RUNNERS: readonly (readonly string[])[] = [['pnpm', 'exec'], ['npx']]

interface ToolCall {
  readonly name: string
  readonly input: Readonly<Record<string, unknown>>
  readonly isError: boolean
}

type Analysis = { readonly known: false } | { readonly known: true, readonly files: ReadonlySet<string>, readonly projects: readonly ProjectReference[] }

const UNKNOWN: Analysis = { known: false }

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function contentBlocks(line: Readonly<Record<string, unknown>>): readonly unknown[] {
  const message = line['message']
  if (!isObject(message)) return []
  const content = message['content']
  return Array.isArray(content) ? content : []
}

function findLine(lines: readonly unknown[], type: string, subtype?: string): Readonly<Record<string, unknown>> | undefined {
  for (const line of lines) {
    if (isObject(line) && line['type'] === type && (subtype === undefined || line['subtype'] === subtype)) return line
  }
  return undefined
}

function failedToolUses(lines: readonly unknown[]): ReadonlySet<string> {
  const failed = new Set<string>()
  for (const line of lines) {
    if (!isObject(line) || line['type'] !== 'user') continue
    for (const block of contentBlocks(line)) {
      if (isObject(block) && block['type'] === 'tool_result' && block['is_error'] === true && typeof block['tool_use_id'] === 'string') {
        failed.add(block['tool_use_id'])
      }
    }
  }
  return failed
}

function deniedToolUses(lines: readonly unknown[]): ReadonlySet<string> {
  const denied = new Set<string>()
  for (const line of lines) {
    if (isObject(line) && line['type'] === 'system' && line['subtype'] === 'permission_denied' && typeof line['tool_use_id'] === 'string') {
      denied.add(line['tool_use_id'])
    }
  }
  return denied
}

function toolCalls(lines: readonly unknown[]): ToolCall[] {
  const failed = failedToolUses(lines)
  // 権限で拒否された呼び出しは実行されていないので、何も読んでいない
  const denied = deniedToolUses(lines)
  const calls: ToolCall[] = []
  for (const line of lines) {
    if (!isObject(line) || line['type'] !== 'assistant') continue
    for (const block of contentBlocks(line)) {
      if (!isObject(block) || block['type'] !== 'tool_use' || typeof block['name'] !== 'string') continue
      if (typeof block['id'] === 'string' && denied.has(block['id'])) continue
      const input = isObject(block['input']) ? block['input'] : {}
      calls.push({ name: block['name'], input, isError: typeof block['id'] === 'string' && failed.has(block['id']) })
    }
  }
  return calls
}

function pluginRoot(pluginPath: string): string | undefined {
  const copy = /^plugin-(.+)$/.exec(path.posix.basename(pluginPath))
  if (copy?.[1] !== undefined) return `plugins/${copy[1]}`
  const inRepository = /\/plugins\/([^/]+)$/.exec(pluginPath)
  return inRepository?.[1] === undefined ? undefined : `plugins/${inRepository[1]}`
}

/**
system の init の plugins から、作業ツリーのプラグインを選ぶ。写し（plugin-<ディレクトリ名>）と、クラウドのスレッドが読むリポの plugins/<ディレクトリ名> の 2 つ
*/
export function pluginCopies(lines: readonly unknown[], repositoryFiles: readonly string[]): PluginCopy[] {
  const init = findLine(lines, 'system', 'init')
  const plugins = init?.['plugins']
  if (!Array.isArray(plugins)) return []
  const files = new Set(repositoryFiles)
  const copies: PluginCopy[] = []
  for (const plugin of plugins) {
    if (!isObject(plugin) || typeof plugin['path'] !== 'string' || typeof plugin['name'] !== 'string') continue
    const root = pluginRoot(plugin['path'])
    if (root !== undefined && files.has(`${root}/.claude-plugin/plugin.json`)) {
      copies.push({ path: plugin['path'], root, name: plugin['name'] })
    }
  }
  return copies
}

function filesUnder(repositoryFiles: readonly string[], directory: string): string[] {
  return repositoryFiles.filter(file => file.startsWith(directory))
}

function startupFiles(repositoryFiles: readonly string[], root: string): string[] {
  const skills = `${root}/skills/`
  const isSkillManifest = (file: string): boolean => file.startsWith(skills) && /^[^/]+\/SKILL\.md$/.test(file.slice(skills.length))
  return repositoryFiles.filter(file =>
    file === `${root}/.claude-plugin/plugin.json`
    || file === `${root}/.mcp.json`
    || file.startsWith(`${root}/hooks/`)
    || file.startsWith(`${root}/agents/`)
    || isSkillManifest(file))
}

function repositoryPathOf(copies: readonly PluginCopy[], filePath: string): string | undefined {
  const normalized = path.posix.normalize(filePath)
  for (const copy of copies) {
    if (normalized.startsWith(`${copy.path}/`)) return `${copy.root}/${normalized.slice(copy.path.length + 1)}`
  }
  return undefined
}

function skillFiles(copies: readonly PluginCopy[], repositoryFiles: readonly string[], skill: string): string[] {
  const separator = skill.indexOf(':')
  const pluginName = separator === -1 ? undefined : skill.slice(0, separator).replace(/^\//, '')
  const skillName = separator === -1 ? skill.replace(/^\//, '') : skill.slice(separator + 1)
  const candidates = copies.filter(copy => pluginName === undefined || copy.name === pluginName)
  const found = candidates
    .map(copy => filesUnder(repositoryFiles, `${copy.root}/skills/${skillName}/`))
    .filter(files => files.length > 0)
  // 接頭辞の無い名前は、1 つの写しだけが持つときに決まる。写しの外のスキルは数えない
  return found.length === 1 ? (found[0] ?? []) : []
}

type McpServer = { readonly type: 'external' } | { readonly type: 'pecot', readonly project: ProjectReference } | { readonly type: 'unknown' }

// MCP のツールの名前から、写しの pecot のサーバを求める
function mcpServer(copies: readonly PluginCopy[], toolName: string): McpServer {
  const rest = toolName.slice(MCP_PREFIX.length)
  const separator = rest.indexOf('__')
  if (separator === -1) return { type: 'external' }
  const pluginAndServer = rest.slice(0, separator)
  for (const copy of copies) {
    if (!pluginAndServer.startsWith(`${copy.name}_`)) continue
    const server = pluginAndServer.slice(copy.name.length + 1)
    return server === path.posix.basename(copy.root) ? pluginServer(copy) : { type: 'external' }
  }
  return { type: 'external' }
}

// ReadMcpResourceTool・ListMcpResourcesTool の server（plugin:<プラグイン>:<サーバ>）から、写しの pecot のサーバを求める
function resourceServer(copies: readonly PluginCopy[], server: unknown): McpServer {
  const match = typeof server === 'string' ? /^plugin:([^:]+):([^:]+)$/.exec(server) ?? undefined : undefined
  const copy = match === undefined ? undefined : copies.find(entry => entry.name === match[1])
  return match === undefined || copy === undefined || match[2] !== path.posix.basename(copy.root) ? { type: 'external' } : pluginServer(copy)
}

function pluginServer(copy: PluginCopy): McpServer {
  const project = SCENARIO_PROJECTS.find(entry => entry.root === copy.root)
  return project === undefined ? { type: 'unknown' } : { type: 'pecot', project: { project: project.project, root: project.root } }
}

// server を省いた ListMcpResourcesTool は、MCP のサーバを持つすべての写しの resource の一覧を返す
function listedServers(copies: readonly PluginCopy[], repositoryFiles: readonly string[], server: unknown): McpServer[] {
  return server === undefined ? copies.filter(copy => repositoryFiles.includes(`${copy.root}/.mcp.json`)).map(copy => pluginServer(copy)) : [resourceServer(copies, server)]
}

function commandWord(command: string): string | undefined {
  let words = command.trim().split(/\s+/).filter(word => word !== '')
  for (const runner of RUNNERS) {
    if (words.slice(0, runner.length).join(' ') === runner.join(' ')) {
      words = words.slice(runner.length)
      break
    }
  }
  return words.find(word => !word.startsWith('-'))
}

interface Collected {
  readonly files: readonly string[]
  readonly projects: readonly ProjectReference[]
}

const NOTHING: Collected = { files: [], projects: [] }

// 1 件の tool の呼び出しで読んだもの。読んだファイルを決められなければ undefined
function collectCall(call: ToolCall, copies: readonly PluginCopy[], repositoryFiles: readonly string[]): Collected | undefined {
  if (UNTRACEABLE_TOOLS.has(call.name)) {
    const text = JSON.stringify(call.input)
    return copies.every(copy => !text.includes(copy.path)) ? NOTHING : undefined
  }
  if (call.name.startsWith(MCP_PREFIX) || call.name === RESOURCE_TOOL || call.name === RESOURCE_LIST_TOOL) {
    // 失敗の結果もサーバが返すので、サーバのファイルは読み込まれている
    const servers = call.name === RESOURCE_LIST_TOOL
      ? listedServers(copies, repositoryFiles, call.input['server'])
      : [call.name === RESOURCE_TOOL ? resourceServer(copies, call.input['server']) : mcpServer(copies, call.name)]
    return servers.some(server => server.type === 'unknown') ? undefined : { files: [], projects: servers.flatMap(server => server.type === 'pecot' ? [server.project] : []) }
  }
  // 失敗した Read・Skill は、ファイルを読み込んでいない
  if (call.isError) return NOTHING
  if (call.name === 'Read' && typeof call.input['file_path'] === 'string') {
    const file = repositoryPathOf(copies, call.input['file_path'])
    if (file === undefined) return NOTHING
    return repositoryFiles.includes(file) ? { files: [file], projects: [] } : undefined
  }
  const skill = call.name === 'Skill' ? call.input['skill'] : undefined
  return typeof skill === 'string' ? { files: skillFiles(copies, repositoryFiles, skill), projects: [] } : NOTHING
}

function streamReads(stream: readonly unknown[], repositoryFiles: readonly string[]): Collected | undefined {
  if (findLine(stream, 'system', 'init') === undefined || findLine(stream, 'result') === undefined) return undefined
  const copies = pluginCopies(stream, repositoryFiles)
  // 写しが無いと、起動のときのファイルとスキルのファイルを決められない
  if (copies.length === 0) return undefined
  const files = copies.flatMap(copy => startupFiles(repositoryFiles, copy.root))
  const projects: ProjectReference[] = []
  const calls = toolCalls(stream)
  for (const call of calls) {
    const collected = collectCall(call, copies, repositoryFiles)
    if (collected === undefined) return undefined
    files.push(...collected.files)
    projects.push(...collected.projects)
  }
  return { files, projects }
}

function commandReads(input: ReadFilesInput): ProjectReference[] | undefined {
  const projects: ProjectReference[] = []
  const commands = input.commands ?? []
  for (const command of commands) {
    const word = commandWord(command)
    const project = word === undefined ? undefined : input.commandProjects?.get(word)
    if (project === undefined) return undefined
    projects.push(project)
  }
  return projects
}

// 子のセッションの読み方にかかわらず、Scenario の実行の条件を決めるファイル
function scenarioFiles(input: ReadFilesInput): string[] {
  const features = input.featuresDirectory
  return [
    input.feature,
    ...SHARED_STEPS.flatMap(prefix => filesUnder(input.repoFiles, prefix)),
    ...(input.kind === 'eval' ? EVAL_RUNNER.flatMap(file => input.repoFiles.filter(candidate => candidate === file)) : []),
    ...filesUnder(input.repoFiles, `${features}/steps/`),
    ...filesUnder(input.repoFiles, `${features}/support/`),
    ...input.repoFiles.filter(file => file === `${features}/cucumber.mjs`),
  ]
}

function analyze(input: ReadFilesInput): Analysis {
  const fromStream = input.stream === undefined ? NOTHING : streamReads(input.stream, input.repoFiles)
  const fromCommands = commandReads(input)
  if (fromStream === undefined || fromCommands === undefined) return UNKNOWN
  const files = new Set([...scenarioFiles(input), ...fromStream.files])
  const projects = [...fromStream.projects, ...fromCommands]
  return { known: true, files, projects: projects.filter((project, index) => projects.findIndex(other => other.project === project.project) === index) }
}

/**
build の入力を nx に問い合わせる project。読み込まれたファイルを決められないときは空
*/
export function requiredProjects(input: ReadFilesInput): readonly ProjectReference[] {
  const analysis = analyze(input)
  return analysis.known ? analysis.projects : []
}

/**
data-model の「読み込まれたファイルの求め方」で、子のセッションとコマンドが読み込んだファイルを求める
*/
export function readFiles(input: ReadFilesInput): ReadFiles {
  const analysis = analyze(input)
  if (!analysis.known) return { known: false, files: [] }
  const files = new Set(analysis.files)
  for (const project of analysis.projects) {
    const inputs = input.targetInputs?.get(project.project)
    if (inputs === undefined) return { known: false, files: [] }
    for (const file of inputs) files.add(file)
    for (const file of filesUnder(input.repoFiles, `${project.root}/cli/templates/`)) files.add(file)
  }
  return { known: true, files: [...files].toSorted(byCodePoint) }
}
