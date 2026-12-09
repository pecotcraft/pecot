import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import path from 'node:path'

import { setWorldConstructor, World } from '@cucumber/cucumber'

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..')

function runId(): string {
  return `${new Date().toISOString().replaceAll(/[-:]/g, '').replace(/\..*$/, '')}-${randomBytes(4).toString('hex')}`
}

/**
1 つの Scenario の実行の状態。子のセッションの作業ディレクトリと写しは、pecot のリポの外に置く
*/
export class ScenarioWorld extends World {
  readonly startedAt = new Date().toISOString()
  readonly runDirectory = path.join(homedir(), '.cache', 'pecot', 'scenario-runs', runId())
  readonly pluginDirs: string[] = []
  readonly commands: string[] = []
  childCwd = path.join(this.runDirectory, 'work')
  streamFile: string | undefined
  lines: readonly unknown[] = []
  commandOutput = ''
  commandExitCode = 0
}

setWorldConstructor(ScenarioWorld)
