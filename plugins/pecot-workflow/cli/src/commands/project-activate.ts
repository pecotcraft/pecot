// project_activate。公式の MCP で読んだボードから設定ファイルを書き、アクティブにする。
import { statSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'

import type { ProjectConfig } from '@pecot/workflow-core/domain/config.js'
import { JSON_NULL } from '@pecot/workflow-core/domain/json-null.js'
import type { JsonObject } from '@pecot/workflow-core/domain/json.js'
import { loadConfig, projectsDirectory } from '@pecot/workflow-core/infra/config-store.js'
import { resolveRealPath } from '@pecot/workflow-core/infra/paths.js'
import { CommandExit, defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { commandHint, hinted, inputHint, inputNameHint } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import type { BoardSnapshot, ConfigPlacement, SyncedProjectConfig } from '@pecot/workflow-core/commands-shared/project-sync.js'
import { syncProjectConfig } from '@pecot/workflow-core/commands-shared/project-sync.js'
import { parseOfficial, PROJECTS_LIST_FIELDS, projectFieldsOf } from './official-reads.js'
import type { ReadProjectField } from './official-reads.js'
import { GET_PROJECT, LIST_PROJECT_VIEWS, LIST_PROJECTS, PROJECT_FIELDS_PAGE, projectOf, projectsPageOf, viewNumbersOf } from './official-reads-project.js'
import type { ReadProject } from './official-reads-project.js'
import { isMissingPath } from './missing-path.js'

const ACTIVATE_PATH = ['project', 'activate']

function isFile(target: string): boolean {
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 利用者が渡した設定ファイルのパス
    return statSync(target).isFile()
  }
  catch (error: unknown) {
    if (isMissingPath(error)) return false
    throw error
  }
}

const CONFIG_MOVED = z.strictObject({
  from: z.string().describe('File name of the old project config'),
  to: z.string().describe('File name the project config was moved to'),
}).nullable().describe('The old project config file that was moved to the new name (null when none)')

// 移した設定ファイルの、名前だけの組
function configMovedOf(placement: Readonly<ConfigPlacement>): z.input<typeof CONFIG_MOVED> {
  return placement.movedFrom === undefined ? JSON_NULL : { from: path.basename(placement.movedFrom), to: path.basename(placement.configPath) }
}

const ACTIVATE_OUTPUT = z.strictObject({
  project: z.string().optional().describe('Name of the project config that was made active'),
  configPath: z.string().describe('Path of the project config file'),
  change: z.enum(['create', 'update', 'unchanged']).describe('What happened to the config file'),
  config_moved: CONFIG_MOVED,
})

type ActivateData = z.input<typeof ACTIVATE_OUTPUT>

const PAGES = z.array(z.unknown())

const ACTIVATE_INPUT = z.strictObject({
  project: z.string().describe('Board number or title, or config file path/file name'),
  owner: z.string().optional().describe('Owner of the board (required unless project is a config file)'),
  owner_type: z.enum(['user', 'org']).optional().describe('Whether the owner is a user or an organization, as passed to projects_get (required unless list_projects or the config gives it)'),
  host: z.string().optional().describe('GitHub host (required unless project is a config file)'),
  reads: z.object({
    project: z.unknown().optional().describe('Result of projects_get with method get_project for the board (when project is a number or a config file)'),
    projects: PAGES.optional().describe('Results of projects_list with method list_projects for the owner, every page (when project is a title)'),
    fields: z.unknown().optional().describe('Result of projects_list with method list_project_fields for the board'),
    views: z.unknown().optional().describe('Result of projects_list with method list_project_views for the board; the board URL in the config opens its first view (omit it for a URL without a view)'),
  }).optional().describe('Results of the official GitHub MCP reads of the board'),
})

type ActivateInput = z.output<typeof ACTIVATE_INPUT>

// 設定ファイルの結果を data に渡す
function reportSynced(out: Readonly<Output<ActivateData>>, synced: Readonly<SyncedProjectConfig>): void {
  out.result({ ...synced.activeProject !== undefined && { project: synced.activeProject }, configPath: synced.configPath, change: synced.change, config_moved: configMovedOf(synced) })
}

// 設定ファイルのパスか、projects/ にあるファイル名か
function findConfigFileArgument(project: string): string | undefined {
  if (isFile(path.resolve(project))) return resolveRealPath(path.resolve(project))
  const named = path.join(projectsDirectory(), project.endsWith('.json') ? project : `${project}.json`)
  return isFile(named) ? named : undefined
}

function loadConfigFile(out: Readonly<Output>, configPath: string): ProjectConfig {
  try {
    return loadConfig(configPath)
  }
  catch (error: unknown) {
    // Python の `except Exception` と同じ範囲（あらゆる Error）で捕まえる
    if (!(error instanceof Error) || error instanceof CommandExit) throw error
    return stopWith(out, `could not load config file ${path.basename(configPath)}: ${error.message}`, 'config-invalid')
  }
}

/**
読むボード。number が無ければ title で list_projects から探す
*/
interface BoardTarget {
  readonly host: string
  readonly owner: string
  readonly ownerType: 'user' | 'org' | undefined
  readonly number: number | undefined
  readonly title: string | undefined
}

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- zod の出力の型
function targetOf(out: Readonly<Output>, input: Readonly<ActivateInput>): BoardTarget {
  const configPath = findConfigFileArgument(input.project)
  if (configPath !== undefined) {
    const config = loadConfigFile(out, configPath)
    if (input.host !== undefined && config.host !== input.host) {
      out.warning(hinted`${inputHint(ACTIVATE_PATH, 'host', input.host)} differs from the config file host (${config.host})\nusing the config file host`)
    }
    const fromUrl = config.project.board_url?.includes('/orgs/') === true ? 'org' : (config.project.board_url?.includes('/users/') === true ? 'user' : undefined)
    return { host: config.host, owner: config.owner, ownerType: input.owner_type ?? fromUrl, number: config.project.number, title: undefined }
  }
  const { host, owner } = input
  if (host === undefined || owner === undefined) {
    stopWith(
      out,
      hinted`${inputNameHint(ACTIVATE_PATH, host === undefined ? 'host' : 'owner')} is required
example: ${commandHint(ACTIVATE_PATH, { project: '1', host: 'github.com', owner: 'example-org', owner_type: 'org' })}
example: ${commandHint(ACTIVATE_PATH, { project: 'ghes.example.com_example-org_1' })}`,
      'invalid-input',
    )
  }
  const isNumber = /^\d+$/u.test(input.project)
  return { host, owner, ownerType: input.owner_type, number: isNumber ? Number(input.project) : undefined, title: isNumber ? undefined : input.project }
}

function requireRead<T>(out: Readonly<Output>, value: T | undefined, message: string): T {
  return value ?? stopWith(out, message, 'invalid-input')
}

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- zod の出力の型
function readProject(out: Readonly<Output>, target: Readonly<BoardTarget>, reads: ActivateInput['reads']): ReadProject {
  if (target.number !== undefined) {
    const read = requireRead(out, reads?.project, `read the board with projects_get (method get_project, owner ${target.owner}, project_number ${String(target.number)}) and pass its result as reads.project`)
    return projectOf(parseOfficial(out, 'projects_get', GET_PROJECT, read, 'reads.project'))
  }
  const pages = requireRead(out, reads?.projects, `read the boards of ${target.owner} with projects_list (method list_projects, every page) and pass the results as reads.projects`)
  const read = pages.map((page, index) => projectsPageOf(parseOfficial(out, 'projects_list', LIST_PROJECTS, page, `reads.projects[${String(index)}]`)))
  const projects = read.flatMap(page => page.projects)
  const found = projects.find(project => project.title === target.title)
  if (found !== undefined) return found
  const more = read.at(-1)?.hasNextPage === true ? '\nthe last page of list_projects has a next page; read it with after and add it to reads.projects' : ''
  return stopWith(out, `project not found: ${String(target.title)}\navailable projects:\n${projects.map(project => `- ${project.title ?? '(untitled)'}`).join('\n')}${more}`, 'project-not-found')
}

// 設定に写す欄の ID は GraphQL の node ID。選択肢の ID は REST と GraphQL で同じ
function fieldNodeOf(out: Readonly<Output>, field: Readonly<ReadProjectField>): JsonObject {
  if (field.nodeId === undefined && field.dataType === 'SINGLE_SELECT') stopWith(out, `the result of projects_list in reads.fields has no node_id for field ${field.name}`, 'github-mcp-shape')
  return {
    id: field.nodeId ?? field.id,
    name: field.name,
    databaseId: Number(field.id),
    ...field.dataType === 'SINGLE_SELECT' && { options: field.options.map(option => ({ id: option.id, name: option.name })) },
  }
}

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- zod の出力の型
function readBoard(out: Readonly<Output>, target: Readonly<BoardTarget>, reads: ActivateInput['reads']): BoardSnapshot {
  const project = readProject(out, target, reads)
  const number = project.number ?? target.number ?? stopWith(out, 'the board read has no number', 'github-mcp-shape')
  const id = project.node_id ?? stopWith(out, `the board read for project #${String(number)} has no node_id`, 'github-mcp-shape')
  const ownerType = target.ownerType ?? (project.owner_type === 'org' || project.owner_type === 'user' ? project.owner_type : undefined)
  if (ownerType === undefined) stopWith(out, hinted`cannot tell whether ${target.owner} is a user or an organization\npass ${inputNameHint(ACTIVATE_PATH, 'owner_type')}, the value given to projects_get`, 'invalid-input')
  const fieldsRead = requireRead(out, reads?.fields, `read the fields of project #${String(number)} with projects_list (method list_project_fields) and pass its result as reads.fields`)
  if (parseOfficial(out, 'projects_list', PROJECT_FIELDS_PAGE, fieldsRead, 'reads.fields').fields.pageInfo?.hasNextPage === true) {
    stopWith(out, 'list_project_fields in reads.fields has a next page; read it with per_page 50, or with after, and pass all the fields', 'invalid-input')
  }
  const fields = projectFieldsOf(parseOfficial(out, 'projects_list', PROJECTS_LIST_FIELDS, fieldsRead, 'reads.fields')).map(field => fieldNodeOf(out, field))
  const views = reads?.views === undefined ? [] : viewNumbersOf(parseOfficial(out, 'projects_list', LIST_PROJECT_VIEWS, reads.views, 'reads.views'))
  return {
    id,
    number,
    title: project.title ?? target.title ?? `#${String(number)}`,
    url: `https://${target.host}/${ownerType === 'org' ? 'orgs' : 'users'}/${target.owner}/projects/${String(number)}`,
    fields,
    viewNumber: views.at(0),
  }
}

export const order = 30

export const tool = defineTool({
  name: 'project_activate',
  title: 'Activate project',
  openWorld: false,
  writes: { destructive: true, idempotent: true },
  description: 'Write the project config of an initialized board from the official GitHub MCP reads in reads, and make it the active project. The registered repositories are kept from the existing config. To change repositories or aggregation_repo, edit the config file directly',
  input: ACTIVATE_INPUT,
  output: ACTIVATE_OUTPUT,
  run: (input, io) => {
    const out = createOutput<ActivateData>(false, io)
    const target = targetOf(out, input)
    const board = readBoard(out, target, input.reads)
    // 中身が同じ設定ファイルは書かず、change を unchanged にしたうえでアクティブにする
    reportSynced(out, syncProjectConfig(out, board, { owner: target.owner, host: target.host, skipIfUnchanged: true, activateIfUnchanged: true, isDryRun: false }))
    return Promise.resolve(0)
  },
})
