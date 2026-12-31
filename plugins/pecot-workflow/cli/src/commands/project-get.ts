// project_get。対象のリポジトリを登録したボードの設定を返す。
import { z } from 'zod'

import type { Repository } from '@pecot/workflow-core/domain/config.js'
import { JSON_NULL } from '@pecot/workflow-core/domain/json-null.js'
import { findConfigFor, getActiveConfigPath, listProjectConfigNames } from '@pecot/workflow-core/infra/config-store.js'
import type { FoundConfig } from '@pecot/workflow-core/infra/config-store.js'
import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { NO_ACTIVE_PROJECT, stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { targetRepository, undecidedBoardReason } from './target-board.js'

const REGISTERED_REPOSITORY = z.strictObject({
  full_name: z.string().describe('Repository (owner/repo)'),
  develop_branch: z.string().nullable().describe('Develop branch (null when not set)'),
  release_branch: z.string().nullable().describe('Release branch (null when not set)'),
})

const GET_OUTPUT = z.strictObject({
  project: z.strictObject({
    name: z.string().describe('Name of the project config'),
    host: z.string().describe('GitHub host'),
    owner: z.string().describe('Owner of the board'),
    number: z.int().describe('Number of the board'),
    aggregation_repo: z.string().nullable().describe('Repository where Epics are created (null when not set)'),
  }).describe('Board that the target repository is registered to'),
  repositories: z.array(REGISTERED_REPOSITORY).describe('Registered repositories, in registration order'),
  configPath: z.string().describe('Absolute path of the config file that was read'),
})

function requireConfigOf(explicit: string | undefined, out: Readonly<Output>): FoundConfig {
  const target = targetRepository(explicit)
  if ('reason' in target) return stopWith(out, target.reason, 'git-unresolved')
  const lookup = findConfigFor(target)
  if (lookup.kind === 'found') return lookup.found
  return stopWith(out, undecidedBoardReason(target, lookup), lookup.kind === 'ambiguous' ? 'no-active-project' : 'repo-not-in-project')
}

function branchOf(name: string | undefined): string | undefined {
  return name === '' ? undefined : name
}

function registeredRepository(entry: Repository): z.input<typeof REGISTERED_REPOSITORY> {
  return {
    full_name: `${entry.owner}/${entry.name}`,
    develop_branch: branchOf(entry.develop_branch) ?? JSON_NULL,
    release_branch: branchOf(entry.release_branch) ?? JSON_NULL,
  }
}

function repositoryLine({ full_name: name, develop_branch: develop, release_branch: release }: Readonly<z.input<typeof REGISTERED_REPOSITORY>>): string {
  const branches = [
    ...develop === JSON_NULL ? [] : [`develop: ${develop}`],
    ...release === JSON_NULL ? [] : [`release: ${release}`],
  ]
  return `- ${name}${branches.length > 0 ? ` (${branches.join(', ')})` : ''}`
}

export const order = 40

export const tool = defineTool({
  name: 'project_get',
  title: 'Get project config',
  openWorld: false,
  description: 'Get the project config of the board that the target repository is registered to: the repository where Epics are created, the registered repositories with their develop and release branches, and the path of the config file. When several boards include the repository, the active one among them is used. Settings that are not registered are null',
  input: z.strictObject({}),
  output: GET_OUTPUT,
  run: (input: { readonly repo?: string | undefined }, io) => {
    const out = createOutput<z.input<typeof GET_OUTPUT>>(false, io)
    if (listProjectConfigNames().length === 0 && getActiveConfigPath() === undefined) return stopWith(out, NO_ACTIVE_PROJECT, 'no-active-project')
    const { name, path: configPath, config } = requireConfigOf(input.repo, out)
    const repositories = config.repositories.map(entry => registeredRepository(entry))
    out.data([
      `project: ${name} (${config.host}, ${config.owner} #${String(config.project.number)})`,
      `aggregation_repo: ${config.aggregation_repo ?? 'none'}`,
      'repositories:',
      ...repositories.length === 0 ? ['- none'] : repositories.map(entry => repositoryLine(entry)),
      `config: ${configPath}`,
    ].join('\n'))
    out.result({
      project: { name, host: config.host, owner: config.owner, number: config.project.number, aggregation_repo: config.aggregation_repo ?? JSON_NULL },
      repositories,
      configPath,
    })
    return Promise.resolve(0)
  },
})
