import { randomInt } from 'node:crypto'
import path from 'node:path'
import process from 'node:process'

import { currentBranch } from './git.js'

const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../../../..')
const OWNER = 'pecotcraft'
const REPOSITORY = 'pecotcraft/pecot-sandbox'
// sandbox-sweep.sh と sandbox-check の「作るものの名前」と同じ値
const PROJECT_NUMBER = 3
const SUFFIX_CHARACTERS = '0123456789abcdefghijklmnopqrstuvwxyz'

export interface SandboxTarget {
  readonly owner: string
  readonly repo: string
  readonly projectNumber: number
  readonly issue: number
  readonly titlePrefix: string
  readonly branchPrefix: string
}

export interface SandboxTargetInput {
  readonly branch?: string
  readonly environment?: Readonly<Record<string, string | undefined>>
}

function issueNumber(branch: string, environment: Readonly<Record<string, string | undefined>>): number {
  const fromEnvironment = environment['PECOT_CUJ_ISSUE']
  if (fromEnvironment !== undefined && /^\d+$/.test(fromEnvironment)) {
    return Number(fromEnvironment)
  }
  const fromBranch = /\/(\d+)$/.exec(branch)?.[1]
  if (fromBranch !== undefined) {
    return Number(fromBranch)
  }
  throw new Error(`cannot determine the Issue number for sandbox names: branch '${branch}' does not end with /<number>. Set PECOT_CUJ_ISSUE to the Issue number`)
}

function randomSuffix(): string {
  return Array.from({ length: 4 }, () => SUFFIX_CHARACTERS[randomInt(SUFFIX_CHARACTERS.length)] ?? '0').join('')
}

/**
検証用のリポとボードと、書き込む名前の接頭辞。Issue の番号は PECOT_CUJ_ISSUE、作業ブランチの末尾の /<数字> の順に読む
*/
export function sandboxTarget(input: SandboxTargetInput = {}): SandboxTarget {
  const issue = issueNumber(input.branch ?? currentBranch(REPOSITORY_ROOT), input.environment ?? process.env)
  const suffix = `${String(issue)}-${randomSuffix()}`
  return { owner: OWNER, repo: REPOSITORY, projectNumber: PROJECT_NUMBER, issue, titlePrefix: `[cuj ${suffix}]`, branchPrefix: `cuj/${suffix}` }
}

function repositoryName(): string {
  return REPOSITORY.slice(OWNER.length + 1)
}

// 公式の MCP のツールのうち、読むだけのもの。ほかは書き込みとして、書き先を確かめる
const READ_TOOL = /^(?:get_|list_|search_)|_(?:read|list|get)$/

function stringArgument(arguments_: Readonly<Record<string, unknown>>, key: string): string | undefined {
  const value = Object.entries(arguments_).find(([name]) => name === key)?.[1]
  return typeof value === 'string' ? value : undefined
}

/**
公式の MCP のツールの書き込みの書き先が、検証用のリポとボードかを確かめる。書き先が違えば、呼ぶ前に例外を投げる。
allowedProjects は、ボードのほかに書いてよい project の番号（このテストが作ったもの）
*/
export function requireSandboxToolCall(name: string, arguments_: Readonly<Record<string, unknown>>, allowedProjects: ReadonlySet<number> = new Set()): void {
  if (READ_TOOL.test(name)) return
  const refuse = (reason: string): never => {
    throw new Error(`検証用のリポとボード（${REPOSITORY}・${OWNER} の ${String(PROJECT_NUMBER)} 番）の外へ書き込もうとしたので止めました: ${name} の ${reason}`)
  }
  const owner = stringArgument(arguments_, 'owner')
  if (owner === undefined) refuse('owner がありません')
  for (const key of ['owner', 'item_owner', 'related_owner']) {
    const value = stringArgument(arguments_, key)
    if (value !== undefined && value.toLowerCase() !== OWNER) refuse(`${key} が ${value} です`)
  }
  for (const key of ['repo', 'item_repo', 'related_repo']) {
    const value = stringArgument(arguments_, key)
    if (value !== undefined && value !== repositoryName()) refuse(`${key} が ${value} です`)
  }
  const project = arguments_['project_number']
  if (project !== undefined && project !== PROJECT_NUMBER && !(typeof project === 'number' && allowedProjects.has(project))) {
    refuse(`project_number が ${JSON.stringify(project)} です`)
  }
}

const GH_WRITE_METHODS: ReadonlySet<string> = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
// gh の読むだけのサブコマンド。ほかは書き込みとして、書き先を確かめる
const GH_READ_COMMANDS: ReadonlySet<string> = new Set(['run view', 'run list', 'variable get', 'variable list', 'pr view', 'pr list', 'issue view', 'issue list', 'auth token', 'auth status'])
// gh api の値を取るフラグ（gh の pkg/cmd/api/api.go）。-i だけが値を取らない 1 文字のフラグ
const GH_API_VALUE_FLAGS: ReadonlySet<string> = new Set(['hostname', 'method', 'field', 'raw-field', 'header', 'preview', 'input', 'template', 'jq', 'cache'])
const GH_API_SHORT_FLAGS: ReadonlyMap<string, string> = new Map([['X', 'method'], ['F', 'field'], ['f', 'raw-field'], ['H', 'header'], ['p', 'preview'], ['t', 'template'], ['q', 'jq']])
const GH_API_BODY_FLAGS: ReadonlySet<string> = new Set(['field', 'raw-field', 'input'])

interface GhApiRequest {
  readonly endpoint: string | undefined
  readonly method: string | undefined
  readonly hasBody: boolean
}

// フラグの名前と、引数に続けた値（--name=value・-Xvalue・-X=value・-iX value）。フラグでない引数は undefined
function ghApiFlag(argument: string): { readonly name: string | undefined, readonly inline: string | undefined } | undefined {
  if (argument.startsWith('--') && argument.length > 2) {
    const separator = argument.indexOf('=')
    return separator === -1 ? { name: argument.slice(2), inline: undefined } : { name: argument.slice(2, separator), inline: argument.slice(separator + 1) }
  }
  if (!argument.startsWith('-') || argument.length === 1) return undefined
  const flags = argument.slice(1).replace(/^i+/, '')
  const value = flags.slice(1).replace(/^=/, '')
  return { name: GH_API_SHORT_FLAGS.get(flags.charAt(0)), inline: value === '' ? undefined : value }
}

// gh api の引数を、gh のフラグの解釈（pflag）と同じ形で読む
function ghApiRequest(arguments_: readonly string[]): GhApiRequest {
  const rest = arguments_.slice(1)
  let endpoint: string | undefined
  let method: string | undefined
  let hasBody = false
  for (let index = 0; index < rest.length; index += 1) {
    const argument = rest.at(index) ?? ''
    const flag = ghApiFlag(argument)
    if (flag === undefined) {
      endpoint ??= argument
      continue
    }
    if (flag.name === undefined || !GH_API_VALUE_FLAGS.has(flag.name)) continue
    const value = flag.inline ?? rest.at(index + 1)
    if (flag.inline === undefined) index += 1
    if (flag.name === 'method') method = value?.toUpperCase()
    else if (GH_API_BODY_FLAGS.has(flag.name)) hasBody = true
  }
  return { endpoint, method, hasBody }
}

function ghOption(arguments_: readonly string[], names: readonly string[]): string | undefined {
  const index = arguments_.findIndex(argument => names.includes(argument))
  if (index !== -1) return arguments_[index + 1]
  const prefixed = arguments_.find(argument => names.some(name => argument.startsWith(`${name}=`)))
  return prefixed?.slice(prefixed.indexOf('=') + 1)
}

// gh api は --method が無いと、パラメータか --input があれば POST にする
function isGhApiWrite(request: GhApiRequest): boolean {
  return request.method === undefined ? request.hasBody : GH_WRITE_METHODS.has(request.method)
}

/**
gh の書き込みの書き先が、検証用のリポかを確かめる。書き先が違えば、実行する前に例外を投げる
*/
export function requireSandboxGhCall(arguments_: readonly string[]): void {
  const request = arguments_[0] === 'api' ? ghApiRequest(arguments_) : undefined
  if (request === undefined ? GH_READ_COMMANDS.has(arguments_.slice(0, 2).join(' ')) : !isGhApiWrite(request)) return
  const repository = request === undefined
    ? ghOption(arguments_, ['-R', '--repo'])
    : /^\/?repos\/([^/]+\/[^/?]+)/.exec(request.endpoint ?? '')?.[1]
  if (repository?.toLowerCase() !== REPOSITORY) {
    throw new Error(`検証用のリポ（${REPOSITORY}）の外へ gh で書き込もうとしたので止めました: gh ${arguments_.slice(0, 3).join(' ')}（書き先 ${repository ?? '不明'}）`)
  }
}
