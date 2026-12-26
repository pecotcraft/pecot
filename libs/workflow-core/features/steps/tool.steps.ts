import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import { fetchRemote, GitCommandError } from '../../src/infra/git.js'
import { callTool, errorOf, resultOf } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

Given(literal('ツールが `origin` から fetch している'), async function (this: CoreWorld) {
  const fetched = await fetchRemote(this.stack.upper, 'origin')
  assert.equal(fetched.succeeded, true, fetched.stderr)
})

When(/^(?:ツール|action )が、.+(?:する|し直す|させる|読み取る)$/u, async function (this: CoreWorld, documentString: string) {
  await callTool(this, documentString)
})

Then(literal('git のコマンドの失敗を示すエラーになる'), function (this: CoreWorld) {
  assert.ok(errorOf(this) instanceof GitCommandError, String(errorOf(this)))
})

Then(literal('「無い」になる'), function (this: CoreWorld) {
  assert.equal(resultOf(this), undefined)
})
