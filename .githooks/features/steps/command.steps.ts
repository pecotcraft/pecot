import { Then, When } from '@cucumber/cucumber'

import { featureRun, runCommand } from '../../../libs/scenario-runs/features/steps/feature-run.ts'
import type { HookWorld } from './world.ts'

When('開発者が次のコマンドを実行する', function (this: HookWorld, command: string) {
  const state = featureRun(this)
  const run = runCommand(state, command)
  state.output = run.output
  state.exitCode = run.exitCode
  this.attach(state.output, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
})

Then('コマンドがエラーを表示せずに終了する', function (this: HookWorld) {
  const state = featureRun(this)
  if (state.exitCode !== 0 || state.output.trim() !== '') throw new Error(`終了コード ${String(state.exitCode)}。出力:\n${state.output}`)
})

Then('コマンドが失敗し、次のメッセージを表示する', function (this: HookWorld, message: string) {
  const state = featureRun(this)
  if (state.exitCode === 0) throw new Error(`コマンドが成功しました。出力:\n${state.output}`)
  if (!state.output.includes(message.trim())) throw new Error(`出力に「${message.trim()}」がありません:\n${state.output}`)
})
