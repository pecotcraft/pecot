// project_list。projects/ にある設定ファイルを並べ、対象のリポジトリの Issue に使用するボードを決める。
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'

import { ConfigError } from '@pecot/workflow-core/domain/config.js'
import { BaseError } from '@pecot/workflow-core/domain/errors.js'
import { compareStrings } from '@pecot/workflow-core/domain/python-format.js'
import { AmbiguousRepositoryError, repositoryFullName, resolveRepository, UnreadableRemoteError } from '@pecot/workflow-core/domain/repository-resolver.js'
import type { RepositoryReference } from '@pecot/workflow-core/domain/repository-resolver.js'
import { PROJECT_ACTIVATE_PATH } from '@pecot/workflow-core/domain/tool-hints/project-activate.js'
import { findConfigFor, getActiveConfigPath, loadConfig, projectsDirectory, registrationHint } from '@pecot/workflow-core/infra/config-store.js'
import type { FoundConfig } from '@pecot/workflow-core/infra/config-store.js'
import { gitRunnerFor } from '@pecot/workflow-core/infra/git.js'
import { resolveRealPath } from '@pecot/workflow-core/infra/paths.js'
import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { commandHint, globalRepositoryHint, hinted, joinHinted, placeholder, RUN_COLON } from '@pecot/workflow-core/commands-shared/command-hint.js'
import type { HintedText } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import { isMissingPath } from './missing-path.js'

// projects/ の *.json のファイル名（名前順）。ディレクトリが無ければ空
function readProjectFiles(directory: string): readonly string[] {
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- プロジェクトルート配下の設定ディレクトリ
    return readdirSync(directory).filter(name => name.endsWith('.json')).toSorted(compareStrings)
  }
  catch (error: unknown) {
    if (isMissingPath(error)) return []
    throw error
  }
}

const LIST_ROW = z.strictObject({
  name: z.string().describe('Name of the project config (the file name without .json)'),
  active: z.boolean().describe('Whether this config is the active project'),
  owner: z.string().optional().describe('Owner of the board, for projects_list and projects_write (omitted when the config cannot be read)'),
  project_number: z.int().optional().describe('Number of the board, for projects_list and projects_write (omitted when the config cannot be read)'),
})

type ListRow = Readonly<z.input<typeof LIST_ROW>>

/**
設定ファイル 1 つの行と、読み取れなかった理由。読み取れない設定の行は name と active だけを持つ
*/
interface ReadProject {
  readonly file: string
  readonly row: ListRow
  readonly problem?: string
}

// 読み取りの誤りの文は、どれもファイルの絶対パスを含む。プログラムの誤りは例外のまま伝える
function problemOf(error: unknown): string {
  if (error instanceof ConfigError) return error.message
  if (error instanceof BaseError) return `could not read config file: ${error.message}`
  throw error
}

function readProject(file: string, active: string | undefined): ReadProject {
  const row = { name: path.parse(file).name, active: active !== undefined && resolveRealPath(file) === active }
  try {
    const config = loadConfig(file)
    return { file, row: { ...row, owner: config.owner, project_number: config.project.number } }
  }
  catch (error: unknown) {
    return { file, row, problem: problemOf(error) }
  }
}

/**
対象のリポジトリの Issue に使用するボードの設定か、決められない理由と対処方法
*/
type BoardDecision = { readonly repository: RepositoryReference, readonly found: FoundConfig } | { readonly reason: string | HintedText }

function unreadableReason(unreadable: readonly ReadProject[]): string {
  const names = unreadable.map(({ row }) => row.name).join(', ')
  return `the repositories of ${names} cannot be read\nfix the config file: ${unreadable.map(({ file }) => file).join(', ')}`
}

const NO_CONFIG = hinted`no project config exists\ncreate one: ${RUN_COLON}${commandHint(PROJECT_ACTIVATE_PATH, { project: placeholder('NUMBER'), host: placeholder('HOST'), owner: placeholder('OWNER') })}`

function repositoryOf(explicit: string | undefined): RepositoryReference | { readonly reason: string | HintedText } {
  try {
    return resolveRepository(explicit, gitRunnerFor()).repository
  }
  catch (error: unknown) {
    if (error instanceof AmbiguousRepositoryError) return { reason: error.message }
    if (error instanceof UnreadableRemoteError) return { reason: hinted`${error.message}\npass ${globalRepositoryHint(placeholder('owner/repo'))}` }
    throw error
  }
}

function lookUpBoard(repository: RepositoryReference): BoardDecision {
  const lookup = findConfigFor(repository)
  if (lookup.kind === 'found') return { repository, found: lookup.found }
  const name = repositoryFullName(repository)
  if (lookup.kind !== 'ambiguous') return { reason: `${name} is not in any project config\n${registrationHint(repository)}` }
  const candidates = lookup.candidates.map(found => found.name)
  return { reason: hinted`${name} is in ${candidates.length} project configs, and none of them is active\n${RUN_COLON}${commandHint(PROJECT_ACTIVATE_PATH, { project: placeholder('NAME') })}\navailable: ${candidates.join(', ')}` }
}

function decideBoard(explicit: string | undefined, projects: readonly ReadProject[]): BoardDecision {
  if (projects.length === 0) return { reason: NO_CONFIG }
  const unreadable = projects.filter(({ problem }) => problem !== undefined)
  if (unreadable.length > 0) return { reason: unreadableReason(unreadable) }
  const repository = repositoryOf(explicit)
  if ('reason' in repository) return repository
  try {
    return lookUpBoard(repository)
  }
  catch (error: unknown) {
    // projects/ の設定はすべて読めているので、残る誤りは .active が指す projects/ の外の設定だけ
    return { reason: `${problemOf(error)}\nfix the config file` }
  }
}

const BOARD = z.strictObject({
  repository: z.string().describe('The target repository (owner/repo)'),
  name: z.string().describe('Name of the project config of the board'),
  owner: z.string().describe('Owner of the board, for projects_list and projects_write'),
  project_number: z.int().describe('Number of the board, for projects_list and projects_write'),
})

const LIST_OUTPUT = z.strictObject({
  projects: z.array(LIST_ROW).describe('Project configs under the projects directory (an empty array when there is none)'),
  board: BOARD.optional().describe('The board to use for the Issues of the target repository: the one whose config includes the repository; when several do, the active one among them. Omitted when it is not decided; warnings then says why and what to do'),
})

export const order = 10

export const tool = defineTool({
  name: 'project_list',
  title: 'List projects',
  openWorld: false,
  description: 'List the boards that have a project config, and return the board to use for the Issues of the target repository (repo, or the git remote without it). When the board is not decided, warnings says why and what to do',
  input: z.strictObject({}),
  output: LIST_OUTPUT,
  run: (input, io) => {
    const out = createOutput<z.input<typeof LIST_OUTPUT>>(false, io)
    const directory = projectsDirectory()
    const active = getActiveConfigPath()
    const projects = readProjectFiles(directory).map(file => readProject(path.join(directory, file), active))
    for (const { problem } of projects) if (problem !== undefined) out.warning(problem)
    const decision = decideBoard(input.repo, projects)
    if ('reason' in decision) out.warning(joinHinted(['board is not decided: ', decision.reason], ''))
    const board = 'found' in decision
      ? { repository: repositoryFullName(decision.repository), name: decision.found.name, owner: decision.found.config.owner, project_number: decision.found.config.project.number }
      : undefined
    out.data([
      '=== Projects ===',
      ...projects.length === 0 ? ['  none'] : projects.map(({ row }) => `  ${row.name}${row.active ? ' [ACTIVE]' : ''}`),
      ...board === undefined ? [] : [`Board for ${board.repository}: ${board.name}`],
    ].join('\n'))
    out.result({ projects: projects.map(({ row }) => row), ...board !== undefined && { board } })
    return Promise.resolve(0)
  },
})
