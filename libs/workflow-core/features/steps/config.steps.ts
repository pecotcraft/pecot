import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import { kindOfFailure } from '../../src/commands-shared/failure.js'
import { errorOf } from './tool.js'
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

Given(literal('`.pecot/config/projects/demo.json` の `project.number` が、文字列 `abc` になっている'), function (this: CoreWorld) {
  writeConfig(this, JSON.stringify({ host: 'github.com', owner: 'acme', project: { number: 'abc', id: 'PVT_1' }, repositories: [{ owner: 'acme', name: 'demo' }] }))
})

Given(literal('`.pecot/config/projects/demo.json` の内容が `{` だけになっている'), function (this: CoreWorld) {
  writeConfig(this, '{')
})

Then(/^失敗の種別が `(.+)` になる$/, function (this: CoreWorld, kind: string) {
  assert.equal(kindOfFailure(errorOf(this)), kind, String(errorOf(this)))
})

Then(literal('エラーメッセージに、設定ファイルのパスと `project.number` が含まれる'), function (this: CoreWorld) {
  assert.ok(messageOf(this).includes(this.configFile), messageOf(this))
  assert.ok(messageOf(this).includes('project.number'), messageOf(this))
})

Then(literal('エラーメッセージに、設定ファイルのパスが含まれる'), function (this: CoreWorld) {
  assert.ok(messageOf(this).includes(this.configFile), messageOf(this))
})
