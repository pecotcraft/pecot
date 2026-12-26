import assert from 'node:assert/strict'

import { Then } from '@cucumber/cucumber'

import type { HookWorld } from './world.ts'

Then('違反の行の番号と桁の番号と、規則の名前 `no-doubled-joshi` が表示される', function (this: HookWorld) {
  assert.match(this.output, /COMMIT_EDITMSG:1:\d+ no-doubled-joshi /)
})
