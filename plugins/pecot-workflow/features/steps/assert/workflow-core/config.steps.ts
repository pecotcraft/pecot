import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'

import { kindOfFailure } from '../../../../../../libs/workflow-core/src/commands-shared/failure.js'
import { loadConfig } from '../../../../../../libs/workflow-core/src/infra/config-store.js'
import { errorOf, runTool } from './tool.js'
import { coreOf, literal, TOOL_STEP } from './state.js'
import type { CoreState } from './state.js'

function writeConfig(core: CoreState, content: string): void {
  const directory = path.join(core.temporaryDirectory(), '.pecot', 'config', 'projects')
  mkdirSync(directory, { recursive: true })
  core.configFile = path.join(directory, 'demo.json')
  writeFileSync(core.configFile, content)
}

function messageOf(core: CoreState): string {
  const error = errorOf(core)
  assert.ok(error instanceof Error, String(error))
  return error.message
}

Given(/^プロジェクトの設定ファイルで、ボードの番号が「(.+)」になっている$/, function (this: World, number: string) {
  const core = coreOf(this)
  writeConfig(core, JSON.stringify({ host: 'github.com', owner: 'acme', project: { number, id: 'PVT_1' }, repositories: [{ owner: 'acme', name: 'demo' }] }))
})

Given(literal('プロジェクトの設定ファイルの内容が、途中で終わっている'), function (this: World) {
  const core = coreOf(this)
  writeConfig(core, '{')
})

When(literal('ツールが、プロジェクトの設定ファイルを読み取る'), TOOL_STEP, async function (this: World) {
  const core = coreOf(this)
  await runTool(core, () => loadConfig(core.configFile))
})

Then(literal('設定ファイルの誤りとして失敗する'), function (this: World) {
  const core = coreOf(this)
  assert.equal(kindOfFailure(errorOf(core)), 'config-invalid', String(errorOf(core)))
})

Then(literal('エラーメッセージに、設定ファイルのパスと、ボードの番号の項目の名前が含まれる'), function (this: World) {
  const core = coreOf(this)
  assert.ok(messageOf(core).includes(core.configFile), messageOf(core))
  assert.ok(messageOf(core).includes('project.number'), messageOf(core))
})

Then(literal('エラーメッセージに、設定ファイルのパスが含まれる'), function (this: World) {
  const core = coreOf(this)
  assert.ok(messageOf(core).includes(core.configFile), messageOf(core))
})
