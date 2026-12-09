import { setWorldConstructor, World } from '@cucumber/cucumber'

import { newRunDirectory } from '../run-directory.js'

/**
@eval の無い Scenario の実行の状態
*/
export class AssertWorld extends World {
  readonly startedAt = new Date().toISOString()
  readonly runDirectory = newRunDirectory()
  readonly commands: string[] = []
  commandOutput = ''
  commandExitCode = 0
}

setWorldConstructor(AssertWorld)
