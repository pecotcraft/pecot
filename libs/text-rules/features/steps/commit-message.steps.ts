import { Given } from '@cucumber/cucumber'

import { DOUBLED } from './sentences.js'
import { literal } from './world.js'
import type { TextRulesWorld } from './world.js'

const SCOPE = ['p-c', 'p-t', 'p-v', 'p-w', 'libs'].join(',')
const FILE = '.git/COMMIT_EDITMSG'
const SCISSORS = '# ------------------------ >8 ------------------------'

Given(literal('コミットメッセージの件名が、scope が 5 つある `type(scope):` で始まる'), function (this: TextRulesWorld) {
  this.content = `fix(${SCOPE}): 設定を修正する\n\n`
})

Given(literal('3 行目の `#` で始まるコメントと、4 行目の本文に、違反のある文がある'), function (this: TextRulesWorld) {
  this.content += `# ${DOUBLED}\n${DOUBLED}\n`
})

Given(literal('`git commit -v` が末尾に追加した差分にも、違反のある文がある'), function (this: TextRulesWorld) {
  this.content += `${SCISSORS}\ndiff --git a/a.md b/a.md\n+${DOUBLED}\n`
  this.write(FILE, this.content)
})
