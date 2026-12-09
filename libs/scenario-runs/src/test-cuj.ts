import { spawnSync } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'

import { selectCommand } from './commands.js'
import { pluginProject } from './domain/projects.js'
import { listScenarios } from './infra/files.js'
import { findRepositoryRoot } from './infra/git.js'

/**
nx の test-cuj から呼ぶ。再実行の選択で選んだ .feature（--all なら全件）だけを cucumber-js に渡し、終了コードを返す
*/
export function testCuj(arguments_: readonly string[], cwd: string): number {
  const { values } = parseArgs({
    args: [...arguments_],
    options: { project: { type: 'string' }, all: { type: 'boolean', default: false } },
  })
  const project = pluginProject(values.project ?? '')
  const repositoryRoot = findRepositoryRoot(cwd)
  const scenarios = values.all
    ? listScenarios(repositoryRoot, 'cuj', project).map(entry => entry.scenario)
    : selectCommand(repositoryRoot, 'cuj', [project], false).map(selection => selection.scenario)
  if (scenarios.length === 0) {
    process.stdout.write(`${project.project}: 再実行する CUJ のテストはありません\n`)
    return 0
  }
  const config = path.posix.join(project.tests, 'cuj', 'cucumber.mjs')
  // 公式の MCP を読む fetch に HTTPS_PROXY を通す
  const environment = { ...process.env, NODE_USE_ENV_PROXY: '1' }
  const run = spawnSync('pnpm', ['exec', 'cucumber-js', '--config', config, ...scenarios], { cwd: repositoryRoot, stdio: 'inherit', env: environment })
  return run.status ?? 1
}
