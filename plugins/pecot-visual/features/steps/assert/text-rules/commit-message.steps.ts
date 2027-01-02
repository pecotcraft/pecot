import { Given, When } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'

import { checkFiles } from './check.js'
import { DOUBLED } from './sentences.js'
import { CHECK_STEP, literal, stateOf } from './state.js'

const SCOPE = ['p-c', 'p-t', 'p-v', 'p-w', 'libs'].join(',')
const FILE = '.git/COMMIT_EDITMSG'
const SCISSORS = '# ------------------------ >8 ------------------------'

Given(literal('コミットメッセージの件名が、scope が 5 つある type(scope): で始まっている'), function (this: World) {
  const state = stateOf(this)
  state.writeTarget(FILE, `fix(${SCOPE}): 設定を修正する\n\n`)
})

Given('コミットメッセージの 3 行目のコメントに、違反のある文がある', function (this: World) {
  const state = stateOf(this)
  state.editTarget(text => `${text}# ${DOUBLED}\n`)
})

Given('コミットメッセージの 4 行目の本文に、違反のある文がある', function (this: World) {
  const state = stateOf(this)
  state.editTarget(text => `${text}${DOUBLED}\n`)
})

// git commit -v が追加する差分と同じ形にする
Given('コミットメッセージの末尾の差分に、違反のある文がある', function (this: World) {
  const state = stateOf(this)
  state.editTarget(text => `${text}${SCISSORS}\ndiff --git a/a.md b/a.md\n+${DOUBLED}\n`)
})

When('開発者が、コミットメッセージを text-rules で検査する', CHECK_STEP, async function (this: World) {
  const state = stateOf(this)
  await checkFiles(state, ['--commit-msg', FILE])
})
