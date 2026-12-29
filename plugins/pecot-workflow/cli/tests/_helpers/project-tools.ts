// project_list・project_activate・project_get のテストが共通で使う、設定ファイルのパスとツールの呼び出し。
import path from 'node:path'

import { DEFAULT_HOST, runCommand, runTool } from './command-harness.js'
import type { CommandResult, CommandRun } from './command-harness.js'

export const PROJECTS_DIRECTORY = '.pecot/config/projects'
export const CONFIG_FILE = `${PROJECTS_DIRECTORY}/${DEFAULT_HOST}_acme_1.json`

const GHES: Partial<CommandRun> = { remote: { host: DEFAULT_HOST }, configFile: CONFIG_FILE }

export async function run(name: string, input: Readonly<Record<string, unknown>>, extra: Partial<CommandRun> = {}): Promise<CommandResult> {
  return await runCommand({ tool: name, arguments: input, ...GHES, ...extra })
}

export const configPathOf = (result: Readonly<Pick<CommandResult, 'directory'>>): string => path.join(result.directory, CONFIG_FILE)
export const CONFIG_NAME = path.parse(CONFIG_FILE).name

export const tool = async (name: string, toolArguments: Readonly<Record<string, unknown>>, extra: Partial<CommandRun> = {}): ReturnType<typeof runTool> =>
  await runTool({ tool: name, arguments: toolArguments, ...GHES, ...extra })
