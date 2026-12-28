// project_get。アクティブな設定の、キーの値か要約を返す。
import path from 'node:path'
import { z } from 'zod'

import type { ProjectConfig, Repository } from '@pecot/workflow-core/domain/config.js'
import { JSON_NULL } from '@pecot/workflow-core/domain/json-null.js'
import { getActiveConfigPath } from '@pecot/workflow-core/infra/config-store.js'
import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { requireActiveConfig, stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'

function requireActiveWithPath(out: Readonly<Output>): { readonly config: ProjectConfig, readonly configPath: string } {
  const config = requireActiveConfig(out)
  const configPath = getActiveConfigPath() ?? stopWith(out, 'cannot determine the config file path', 'config-invalid')
  return { config, configPath }
}

// 設定のキーの管理。今のキーは aggregation_repo だけ

const CONFIG_KEY = z.enum(['aggregation_repo']).describe('Key of the project config (aggregation_repo: the Epic aggregation repository)')

type ConfigKey = z.infer<typeof CONFIG_KEY>

/**
設定の 1 つのキーへの get。stdout・stderr に結果を出し、失敗なら止まる
*/
interface ConfigKeyOperations {
  readonly get: (out: Readonly<Output<GetData>>) => void
}

const CONFIG_KEY_FIELD = z.enum(['aggregation_repo']).describe('Key of the project config')

const SUMMARY_REPOSITORY = z.strictObject({
  full_name: z.string().describe('Repository (owner/repo)'),
  develop_branch: z.string().nullable().describe('Develop branch (null when not set)'),
  release_branch: z.string().nullable().describe('Release branch (null when not set)'),
})

const GET_OUTPUT = z.strictObject({
  key: CONFIG_KEY_FIELD.optional().describe('Key that was read (omitted when key was not given)'),
  value: z.string().optional().describe('Value of the key (omitted when it is not set, or when key was not given)'),
  project: z.strictObject({
    name: z.string().describe('Name of the project config'),
    host: z.string().describe('GitHub host'),
    owner: z.string().describe('Owner of the board'),
    number: z.int().describe('Number of the board'),
    aggregation_repo: z.string().nullable().describe('Epic aggregation repository (null when not set)'),
  }).optional().describe('Overview of the active project (only when key was not given)'),
  repositories: z.array(SUMMARY_REPOSITORY).optional().describe('Registered repositories, in registration order (only when key was not given)'),
  configPath: z.string().optional().describe('Absolute path of the project config file (only when key was not given)'),
})

type GetData = z.input<typeof GET_OUTPUT>

// キーを足したら、ここに操作を足さないと型の確認で止まる
const CONFIG_KEY_OPERATIONS: Readonly<Record<ConfigKey, ConfigKeyOperations>> = {
  aggregation_repo: {
    get: (out) => {
      const value = requireActiveConfig(out).aggregation_repo
      out.data(value ?? 'none')
      out.result({ key: 'aggregation_repo', ...value !== undefined && { value } })
    },
  },
}

function summaryRepository(entry: Repository): z.input<typeof SUMMARY_REPOSITORY> {
  return {
    full_name: `${entry.owner}/${entry.name}`,
    develop_branch: entry.develop_branch ?? JSON_NULL,
    release_branch: entry.release_branch ?? JSON_NULL,
  }
}

function repositoryLine(entry: Repository): string {
  const branches = [
    ...entry.develop_branch === undefined || entry.develop_branch === '' ? [] : [`develop: ${entry.develop_branch}`],
    ...entry.release_branch === undefined || entry.release_branch === '' ? [] : [`release: ${entry.release_branch}`],
  ]
  return `- ${entry.owner}/${entry.name}${branches.length > 0 ? ` (${branches.join(', ')})` : ''}`
}

// key を省いたときの、アクティブな設定の要約
function showSummary(out: Readonly<Output<GetData>>): void {
  const { config, configPath } = requireActiveWithPath(out)
  const name = path.parse(configPath).name
  out.data([
    `project: ${name} (${config.host}, ${config.owner} #${String(config.project.number)})`,
    `aggregation_repo: ${config.aggregation_repo ?? 'none'}`,
    'repositories:',
    ...config.repositories.length === 0 ? ['- none'] : config.repositories.map(entry => repositoryLine(entry)),
    `config: ${configPath}`,
  ].join('\n'))
  out.result({
    project: { name, host: config.host, owner: config.owner, number: config.project.number, aggregation_repo: config.aggregation_repo ?? JSON_NULL },
    repositories: config.repositories.map(entry => summaryRepository(entry)),
    configPath,
  })
}

export const order = 40

export const tool = defineTool({
  name: 'project_get',
  title: 'Get project config',
  openWorld: false,
  description: 'Show the value of a key of the project config (aggregation_repo: the Epic aggregation repository), or without key, the overview of the active project, its registered repositories with their branches, and the path of the config file',
  input: z.strictObject({ key: CONFIG_KEY.optional() }),
  output: GET_OUTPUT,
  run: (input, io) => {
    const out = createOutput<GetData>(false, io)
    if (input.key === undefined) showSummary(out)
    else CONFIG_KEY_OPERATIONS[input.key].get(out)
    return Promise.resolve(0)
  },
})
