/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- GitHubClient は内部の状態を持つ */
// auto gate・start・finish が共有する、設定の確かめ・環境変数の読み方・GitHub の読み取り。
import path from 'node:path'

import { inlineCode } from '@pecot/workflow-core/domain/auto-result.js'
import { ConfigError } from '@pecot/workflow-core/domain/config.js'
import type { ProjectConfig } from '@pecot/workflow-core/domain/config.js'
import type { RunIdentity } from '@pecot/workflow-core/domain/review-finish.js'
import type { RepositoryReference } from '@pecot/workflow-core/domain/repository-resolver.js'
import { isWritePermission } from '@pecot/workflow-core/domain/write-permission.js'
import { configLookupFailure, findConfigFor, listProjectConfigNames } from '@pecot/workflow-core/infra/config-store.js'
import type { ConfigLookup } from '@pecot/workflow-core/infra/config-store.js'
import type { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import { GitHubAPIError } from '@pecot/workflow-core/infra/github/errors.js'
import { projectRoot } from '@pecot/workflow-core/infra/paths.js'
import { commandHint, hinted, RUN_COLON } from '@pecot/workflow-core/commands-shared/command-hint.js'
import type { HintedText } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { kindOfFailure } from '@pecot/workflow-core/commands-shared/failure.js'
import type { FailureKind } from '@pecot/workflow-core/commands-shared/failure-kind.js'
import { issuePath } from '@pecot/workflow-core/commands-shared/issue-shared.js'
import type { IssueTarget } from '@pecot/workflow-core/commands-shared/issue-shared.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'

export const DEFAULT_AUTO_LABEL = 'pecot-auto'
const DEFAULT_SERVER_URL = 'https://github.com'

// 環境変数の宣言の確かめ（.githooks/tests/test_nx_env_inputs.py）が名前を拾えるよう、process.env は名前の文字列で読む
function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed === '' ? undefined : trimmed
}

export function autoLabel(): string {
  return nonEmpty(process.env['PECOT_AUTO_LABEL']) ?? DEFAULT_AUTO_LABEL
}

export function runIdentity(): RunIdentity | undefined {
  const runId = nonEmpty(process.env['GITHUB_RUN_ID'])
  return runId === undefined ? undefined : { runId, attempt: nonEmpty(process.env['GITHUB_RUN_ATTEMPT']) ?? '1' }
}

/**
実行の記録の URL。GITHUB_REPOSITORY か GITHUB_RUN_ID が無ければ undefined
*/
export function runUrl(): string | undefined {
  const repository = nonEmpty(process.env['GITHUB_REPOSITORY'])
  const runId = nonEmpty(process.env['GITHUB_RUN_ID'])
  if (repository === undefined || runId === undefined) return undefined
  const server = (nonEmpty(process.env['GITHUB_SERVER_URL']) ?? DEFAULT_SERVER_URL).replace(/\/+$/u, '')
  return `${server}/${repository}/actions/runs/${runId}`
}

export function issueDisplay(target: Readonly<IssueTarget>): string {
  return `Issue ${issuePath(target.owner, target.repository, target.number)}`
}

/**
設定を選べなかった原因。message はログの英語の文、text は結果のコメントに書く原因と直し方
*/
export interface AutoConfigMissing {
  readonly kind: 'missing'
  readonly message: string | HintedText
  readonly failure: FailureKind
  readonly text: string
}

export type AutoConfigLookup = AutoConfigMissing | { readonly kind: 'found', readonly config: ProjectConfig }

const PROJECTS_PATH = inlineCode('.pecot/config/projects/')
const PROJECT_VARIABLE = `変数 ${inlineCode('PECOT_AUTO_PROJECT')}`
const ACTIVATE_TOOL = `pecot-workflow の MCP ツール ${inlineCode('project_activate')}`
const LINK_TOOL = `pecot-workflow の MCP ツール ${inlineCode('project_link')}`

function namesText(names: readonly string[]): string {
  return names.map(name => inlineCode(name)).join('・')
}

/**
findConfigFor が設定を選べなかったときの、結果のコメントに書く原因と直し方
*/
export function configMissingText(lookup: Exclude<ConfigLookup, { readonly kind: 'found' }>, target: Readonly<RepositoryReference>): string {
  const repository = inlineCode(`${target.owner}/${target.repository}`)
  switch (lookup.kind) {
    case 'unknown-project': {
      const names = listProjectConfigNames()
      return names.length === 0
        ? `${PROJECT_VARIABLE} の値 ${inlineCode(lookup.project)} の設定が ${PROJECTS_PATH} に無い。${PROJECTS_PATH} には設定が 1 つも無い。\n\n${ACTIVATE_TOOL} で設定を作って既定のブランチに入れ、${PROJECT_VARIABLE} をその名前にする。`
        : `${PROJECT_VARIABLE} の値 ${inlineCode(lookup.project)} の設定が ${PROJECTS_PATH} に無い。ある設定は ${namesText(names)} だ。\n\n${PROJECT_VARIABLE} を、ある設定の名前（${inlineCode('.json')} を除く）にする。`
    }
    case 'none': {
      const names = listProjectConfigNames()
      return names.length === 0
        ? `既定のブランチの ${PROJECTS_PATH} に、プロジェクトの設定が 1 つも無い。\n\n${ACTIVATE_TOOL} で設定を作り、既定のブランチに入れる。`
        : `${repository} を含むプロジェクトの設定が ${PROJECTS_PATH} に無い。ある設定は ${namesText(names)} だ。\n\n${LINK_TOOL} でこのリポを設定に足し、既定のブランチに入れる。`
    }
    case 'ambiguous': {
      return `${repository} を含むプロジェクトの設定が ${String(lookup.candidates.length)} つあり、使う設定を選べない。このリポを含む設定は ${namesText(lookup.candidates.map(found => found.name))} だ。\n\n${PROJECT_VARIABLE} に、使う設定の名前（${inlineCode('.json')} を除く）を置く。`
    }
    case 'not-in-project': {
      const name = inlineCode(lookup.found.name)
      return `${PROJECT_VARIABLE} の設定 ${name} に、${repository} が無い。\n\n${PROJECT_VARIABLE} をこのリポを含む設定の名前にするか、${LINK_TOOL} で設定 ${name} にこのリポを足して既定のブランチに入れる。`
    }
  }
}

function invalidConfigText(message: string): string {
  // 実行の記録の一時のパスを、リポの中のパスにする
  const relative = message.replaceAll(`${projectRoot()}${path.sep}`, '')
  return `プロジェクトの設定のファイルを読めない。読めなかった理由は ${inlineCode(relative)} だ。\n\nファイルの JSON を直すか、${ACTIVATE_TOOL} で設定を作り直して、既定のブランチに入れる。`
}

function noStatusText(name: string): string {
  return `プロジェクトの設定 ${inlineCode(name)} に、Status の欄（${inlineCode('fields.status')}）が無い。\n\n${ACTIVATE_TOOL} で設定を作り直し、既定のブランチに入れる。`
}

/**
対象のリポの設定を選び、既定の Status（fields.status）があることを確かめる。選べなければ、止めずに原因を返す
*/
export function lookupAutoConfig(target: Readonly<RepositoryReference>, project: string | undefined, commandPath: readonly string[]): AutoConfigLookup {
  let lookup: ConfigLookup
  try {
    lookup = findConfigFor(target, project)
  }
  catch (error: unknown) {
    if (!(error instanceof ConfigError)) throw error
    return { kind: 'missing', message: error.message, failure: 'config-invalid', text: invalidConfigText(error.message) }
  }
  if (lookup.kind !== 'found') {
    const { message, kind } = configLookupFailure(lookup, target, commandPath)
    return { kind: 'missing', message, failure: kind, text: configMissingText(lookup, target) }
  }
  const { name, config } = lookup.found
  if (config.project.fields.status !== undefined) return { kind: 'found', config }
  const message = hinted`the project config has no Status field (fields.status)\n${RUN_COLON}${commandHint(['project', 'activate'], { project: String(config.project.number), owner: config.owner })}`
  return { kind: 'missing', message, failure: 'not-initialized', text: noStatusText(name) }
}

/**
lookupAutoConfig で設定を選ぶ。選べなければ、原因の英語の文を error の行にして止まる
*/
export function requireAutoConfig(out: Readonly<Output>, target: Readonly<RepositoryReference>, project: string | undefined, commandPath: readonly string[]): ProjectConfig {
  const lookup = lookupAutoConfig(target, project, commandPath)
  return lookup.kind === 'found' ? lookup.config : stopWith(out, lookup.message, lookup.failure)
}

export async function readOrStop<T>(out: Readonly<Output>, what: string, read: () => Promise<T>): Promise<T> {
  try {
    return await read()
  }
  catch (error: unknown) {
    if (!(error instanceof GitHubAPIError)) throw error
    return stopWith(out, `could not read ${what}: ${error.message}`, kindOfFailure(error))
  }
}

/**
書き込み権限（admin・write）を持つか。[bot] の名前と、読めないとき（404・API の失敗）は持たない側に倒す
*/
export async function hasWritePermission(out: Readonly<Output>, client: GitHubClient, repository: Readonly<RepositoryReference>, login: string): Promise<boolean> {
  if (login.endsWith('[bot]')) return false
  try {
    return isWritePermission(await client.getCollaboratorPermission(repository.owner, repository.repository, login))
  }
  catch (error: unknown) {
    if (!(error instanceof GitHubAPIError)) throw error
    out.warning(`could not read the permission of ${login}: ${error.message}`)
    return false
  }
}

/**
logins のうち、書き込み権限を持つ人
*/
export async function writersAmong(out: Readonly<Output>, client: GitHubClient, repository: Readonly<RepositoryReference>, logins: readonly string[]): Promise<ReadonlySet<string>> {
  const checked = await Promise.all(logins.map(async login => await hasWritePermission(out, client, repository, login)))
  return new Set(logins.filter((_login, index) => checked.at(index) === true))
}
