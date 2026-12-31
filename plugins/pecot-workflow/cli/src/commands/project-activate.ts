// project_activate。公式の MCP で読んだボードから設定ファイルを書き、アクティブにする。
import path from 'node:path'
import { z } from 'zod'

import type { ProjectConfig } from '@pecot/workflow-core/domain/config.js'
import { JSON_NULL } from '@pecot/workflow-core/domain/json-null.js'
import type { JsonObject } from '@pecot/workflow-core/domain/json.js'
import type { BoardIdentity } from '@pecot/workflow-core/domain/migration.js'
import { loadNamedConfig, unknownProjectMessage } from '@pecot/workflow-core/infra/config-store.js'
import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { commandHint, hinted, inputHint, inputNameHint } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import type { BoardSnapshot, ConfigPlacement, SyncedProjectConfig } from '@pecot/workflow-core/commands-shared/project-sync.js'
import { syncProjectConfig } from '@pecot/workflow-core/commands-shared/project-sync.js'
import { parseOfficial, PROJECTS_LIST_FIELDS, projectFieldsOf } from './official-reads.js'
import type { ReadProjectField } from './official-reads.js'
import { GET_PROJECT, PROJECT_FIELDS_PAGE, projectOf } from './official-reads-project.js'
import type { ReadProject } from './official-reads-project.js'

const ACTIVATE_PATH = ['project', 'activate']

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

const ACTIVATE_INPUT = z.strictObject({
  project: z.string().describe('Board number, or name of a project config (.json can be left out)'),
  owner: z.string().optional().describe('Owner of the board (required unless project is a project config)'),
  host: z.string().optional().describe('GitHub host (required unless project is a project config)'),
  reads: z.strictObject({
    project: z.unknown().optional().describe('Result of projects_get with method get_project for the board'),
    fields: z.unknown().optional().describe('Result of projects_list with method list_project_fields for the board'),
  }).optional().describe('Results of the official GitHub MCP reads of the board'),
})

type ActivateInput = z.output<typeof ACTIVATE_INPUT>

// 設定ファイルの結果を data に渡す
function reportSynced(out: Readonly<Output<ActivateData>>, synced: Readonly<SyncedProjectConfig>): void {
  out.result({ ...synced.activeProject !== undefined && { project: synced.activeProject }, configPath: synced.configPath, change: synced.change, config_moved: configMovedOf(synced) })
}

// 設定の名前で、projects/ の設定を読む
function configNamed(out: Readonly<Output>, name: string): ProjectConfig {
  return loadNamedConfig(name)?.config ?? stopWith(out, unknownProjectMessage(name), 'project-not-found')
}

// 指定されたボード。ホストの名前は大文字と小文字を区別しないので、小文字にそろえる。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- zod の出力の型
function targetOf(out: Readonly<Output>, input: Readonly<ActivateInput>): BoardIdentity {
  if (!/^\d+$/u.test(input.project)) {
    const config = configNamed(out, input.project)
    if (input.host !== undefined && config.host.toLowerCase() !== input.host.toLowerCase()) {
      out.warning(hinted`${inputHint(ACTIVATE_PATH, 'host', input.host)} differs from the config file host (${config.host})\nusing the config file host`)
    }
    return { host: config.host.toLowerCase(), owner: config.owner, number: config.project.number }
  }
  const { host, owner } = input
  if (host === undefined || owner === undefined) {
    stopWith(
      out,
      hinted`${inputNameHint(ACTIVATE_PATH, host === undefined ? 'host' : 'owner')} is required
example: ${commandHint(ACTIVATE_PATH, { project: '1', host: 'github.com', owner: 'example-org' })}
example: ${commandHint(ACTIVATE_PATH, { project: 'ghes.example.com_example-org_1' })}`,
      'invalid-input',
    )
  }
  return { host: host.toLowerCase(), owner, number: Number(input.project) }
}

function readProjectMessage(target: Readonly<BoardIdentity>): string {
  return `read the board on ${target.host} with projects_get (method get_project, owner ${target.owner}, project_number ${String(target.number)}) and pass its result as reads.project`
}

// 足りない読み取りの案内。読み直しが 1 回で済むように、すべてを並べる。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- zod の出力の型
function missingReads(out: Readonly<Output>, target: Readonly<BoardIdentity>, reads: ActivateInput['reads']): readonly string[] {
  const missing = reads?.project === undefined ? [readProjectMessage(target)] : []
  if (reads?.fields === undefined) {
    return [...missing, `read the fields of the board with projects_list (method list_project_fields, owner ${target.owner}, project_number ${String(target.number)}) and pass its result as reads.fields`]
  }
  const hasNextPage = parseOfficial(out, 'projects_list', PROJECT_FIELDS_PAGE, reads.fields, 'reads.fields').fields.pageInfo?.hasNextPage === true
  return hasNextPage ? [...missing, 'list_project_fields in reads.fields has a next page; read it with perPage 50, or with after, and pass all the fields'] : missing
}

interface CheckedProject {
  readonly id: string
  readonly number: number
  readonly owner: string
  readonly title: string
}

// 所有者のプロフィールの URL のホスト。公式の MCP は URL を省くことがある
function hostOf(profileUrl: string | undefined): string | undefined {
  return profileUrl !== undefined && URL.canParse(profileUrl) ? new URL(profileUrl).host : undefined
}

// 読んだボードが、指定されたボードかを確かめる。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- zod の出力の型
function checkedProject(out: Readonly<Output>, target: Readonly<BoardIdentity>, read: Readonly<ReadProject>): CheckedProject {
  const { number, node_id: id, title } = read
  const owner = read.owner?.login
  if (number === undefined || owner === undefined || id === undefined) {
    const name = number === undefined ? 'number' : (owner === undefined ? 'owner.login' : 'node_id')
    stopWith(out, `the result of projects_get in reads.project has no ${name}`, 'github-mcp-shape')
  }
  const host = hostOf(read.owner?.profile_url) ?? target.host
  if (number !== target.number || owner.toLowerCase() !== target.owner.toLowerCase() || host !== target.host) {
    stopWith(out, `the board in reads.project is project #${String(number)} of ${owner} on ${host}, not project #${String(target.number)} of ${target.owner} on ${target.host}\n${readProjectMessage(target)}`, 'invalid-input')
  }
  return { id, number, owner, title: title ?? `#${String(number)}` }
}

// 設定に写す欄の ID は GraphQL の node ID。選択肢の ID は REST と GraphQL で同じ
function fieldNodeOf(out: Readonly<Output>, field: Readonly<ReadProjectField>): JsonObject {
  if (field.nodeId === undefined && field.dataType === 'SINGLE_SELECT') stopWith(out, `the result of projects_list in reads.fields has no node_id for field ${field.name}`, 'github-mcp-shape')
  return {
    id: field.nodeId ?? field.id,
    name: field.name,
    ...field.dataType === 'SINGLE_SELECT' && { options: field.options.map(option => ({ id: option.id, name: option.name })) },
  }
}

// 所有者の表記は、読んだボードのものを使う。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- zod の出力の型
function readBoard(out: Readonly<Output>, target: Readonly<BoardIdentity>, reads: ActivateInput['reads']): BoardSnapshot & { readonly owner: string } {
  const missing = missingReads(out, target, reads)
  if (missing.length > 0) stopWith(out, missing.join('\n'), 'invalid-input')
  const project = checkedProject(out, target, projectOf(parseOfficial(out, 'projects_get', GET_PROJECT, reads?.project, 'reads.project')))
  const fields = projectFieldsOf(parseOfficial(out, 'projects_list', PROJECTS_LIST_FIELDS, reads?.fields, 'reads.fields')).map(field => fieldNodeOf(out, field))
  return { ...project, fields }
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
    reportSynced(out, syncProjectConfig(out, board, { owner: board.owner, host: target.host, skipIfUnchanged: true, activateIfUnchanged: true, isDryRun: false }))
    return Promise.resolve(0)
  },
})
