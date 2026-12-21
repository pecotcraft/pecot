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
const GH_FIELD_OPTIONS: ReadonlySet<string> = new Set(['-f', '-F', '--field', '--raw-field'])
// gh の読むだけのサブコマンド。ほかは書き込みとして、書き先を確かめる
const GH_READ_COMMANDS: ReadonlySet<string> = new Set(['run view', 'run list', 'variable get', 'variable list', 'pr view', 'pr list', 'issue view', 'issue list', 'auth token', 'auth status'])

function ghOption(arguments_: readonly string[], names: readonly string[]): string | undefined {
  const index = arguments_.findIndex(argument => names.includes(argument))
  if (index !== -1) return arguments_[index + 1]
  const prefixed = arguments_.find(argument => names.some(name => argument.startsWith(`${name}=`)))
  return prefixed?.slice(prefixed.indexOf('=') + 1)
}

function isGhWrite(arguments_: readonly string[]): boolean {
  if (arguments_[0] === 'api') {
    const method = ghOption(arguments_, ['-X', '--method'])?.toUpperCase()
    // gh api は -f・-F があると既定で POST にする
    return method === undefined ? arguments_.some(argument => GH_FIELD_OPTIONS.has(argument)) : GH_WRITE_METHODS.has(method)
  }
  return !GH_READ_COMMANDS.has(arguments_.slice(0, 2).join(' '))
}

/**
gh の書き込みの書き先が、検証用のリポかを確かめる。書き先が違えば、実行する前に例外を投げる
*/
export function requireSandboxGhCall(arguments_: readonly string[]): void {
  if (!isGhWrite(arguments_)) return
  const repository = arguments_[0] === 'api'
    ? /^\/?repos\/([^/]+\/[^/?]+)/.exec(arguments_.find(argument => !argument.startsWith('-') && argument !== 'api' && argument.includes('/')) ?? '')?.[1]
    : ghOption(arguments_, ['-R', '--repo'])
  if (repository?.toLowerCase() !== REPOSITORY) {
    throw new Error(`検証用のリポ（${REPOSITORY}）の外へ gh で書き込もうとしたので止めました: gh ${arguments_.slice(0, 3).join(' ')}（書き先 ${repository ?? '不明'}）`)
  }
}
