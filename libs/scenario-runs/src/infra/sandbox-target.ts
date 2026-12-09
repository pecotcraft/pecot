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
