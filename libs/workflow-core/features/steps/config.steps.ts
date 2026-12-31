import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { kindOfFailure } from '../../src/commands-shared/failure.js'
import { loadConfig } from '../../src/infra/config-store.js'
import { errorOf, runTool } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

function writeConfig(world: CoreWorld, content: string): void {
  const directory = path.join(world.temporaryDirectory(), '.pecot', 'config', 'projects')
  mkdirSync(directory, { recursive: true })
  world.configFile = path.join(directory, 'demo.json')
  writeFileSync(world.configFile, content)
}

function messageOf(world: CoreWorld): string {
  const error = errorOf(world)
  assert.ok(error instanceof Error, String(error))
  return error.message
}

Given(/^プロジェクトの設定ファイルで、ボードの番号が「(.+)」になっている$/, function (this: CoreWorld, number: string) {
  writeConfig(this, JSON.stringify({ host: 'github.com', owner: 'acme', project: { number, id: 'PVT_1' }, repositories: [{ owner: 'acme', name: 'demo' }] }))
})

Given(literal('プロジェクトの設定ファイルの内容が、途中で終わっている'), function (this: CoreWorld) {
  writeConfig(this, '{')
})

When(literal('ツールが、プロジェクトの設定ファイルを読み取る'), async function (this: CoreWorld) {
  await runTool(this, () => loadConfig(this.configFile))
})

Then(literal('設定ファイルの誤りとして失敗する'), function (this: CoreWorld) {
  assert.equal(kindOfFailure(errorOf(this)), 'config-invalid', String(errorOf(this)))
})

Then(literal('エラーメッセージに、設定ファイルのパスと、ボードの番号の項目の名前が含まれる'), function (this: CoreWorld) {
  assert.ok(messageOf(this).includes(this.configFile), messageOf(this))
  assert.ok(messageOf(this).includes('project.number'), messageOf(this))
})

Then(literal('エラーメッセージに、設定ファイルのパスが含まれる'), function (this: CoreWorld) {
  assert.ok(messageOf(this).includes(this.configFile), messageOf(this))
})
