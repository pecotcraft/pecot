import { When } from '@cucumber/cucumber'

import { featureRun, runCommand } from '../../../scenario-runs/features/steps/feature-run.ts'
import type { CiWorld } from './world.ts'

When('開発者が次のコマンドを実行する', function (this: CiWorld, command: string) {
  const state = featureRun(this)
  const run = runCommand(state, command)
  state.output = run.output
  state.exitCode = run.exitCode
  this.attach(state.output, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
})
