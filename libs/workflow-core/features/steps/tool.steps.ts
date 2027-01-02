import assert from 'node:assert/strict'

import { Then } from '@cucumber/cucumber'

import { GitCommandError } from '../../src/infra/git.js'
import { errorOf, resultOf } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

Then(literal('git の失敗を示すエラーになる'), function (this: CoreWorld) {
  assert.ok(errorOf(this) instanceof GitCommandError, String(errorOf(this)))
})

Then(literal('「無い」が返る'), function (this: CoreWorld) {
  assert.equal(resultOf(this), undefined)
})
