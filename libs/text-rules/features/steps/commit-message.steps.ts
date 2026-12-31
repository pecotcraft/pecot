import { Given, When } from '@cucumber/cucumber'

import { checkFiles } from './check.js'
import { DOUBLED } from './sentences.js'
import { literal } from './world.js'
import type { TextRulesWorld } from './world.js'

const SCOPE = ['p-c', 'p-t', 'p-v', 'p-w', 'libs'].join(',')
const FILE = '.git/COMMIT_EDITMSG'
const SCISSORS = '# ------------------------ >8 ------------------------'

Given(literal('コミットメッセージの件名が、scope が 5 つある type(scope): で始まっている'), function (this: TextRulesWorld) {
  this.writeTarget(FILE, `fix(${SCOPE}): 設定を修正する\n\n`)
})

Given('コミットメッセージの 3 行目のコメントに、違反のある文がある', function (this: TextRulesWorld) {
  this.editTarget(text => `${text}# ${DOUBLED}\n`)
})

Given('コミットメッセージの 4 行目の本文に、違反のある文がある', function (this: TextRulesWorld) {
  this.editTarget(text => `${text}${DOUBLED}\n`)
})

// git commit -v が追加する差分と同じ形にする
Given('コミットメッセージの末尾の差分に、違反のある文がある', function (this: TextRulesWorld) {
  this.editTarget(text => `${text}${SCISSORS}\ndiff --git a/a.md b/a.md\n+${DOUBLED}\n`)
})

When('開発者が、コミットメッセージを text-rules で検査する', async function (this: TextRulesWorld) {
  await checkFiles(this, ['--commit-msg', FILE])
})
