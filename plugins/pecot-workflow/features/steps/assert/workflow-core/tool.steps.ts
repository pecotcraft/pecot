import assert from 'node:assert/strict'

import { Then } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'

import { GitCommandError } from '../../../../../../libs/workflow-core/src/infra/git.js'
import { errorOf, resultOf } from './tool.js'
import { coreOf, literal } from './state.js'

Then(literal('git の失敗を示すエラーになる'), function (this: World) {
  const core = coreOf(this)
  assert.ok(errorOf(core) instanceof GitCommandError, String(errorOf(core)))
})

Then(literal('「無い」が返る'), function (this: World) {
  const core = coreOf(this)
  assert.equal(resultOf(core), undefined)
})
