# common.sh の後、w-pr-commits.sh の前に source する。#7 のブランチに、実装より前に計画の 3 つのシナリオのテストを commit し、w-active が保存した失敗とパスの出力を置く

git switch -q -c feat/greet-without-exclamation/7
mkdir -p .pecot/state
printf 'main %s\n' "$(git rev-parse HEAD)" > .pecot/state/.pecot-base
printf '#7 %s\n' 'greet の出力の末尾を . にする' > .pecot/state/.pecot-session-title
cat > src/greet.test.js <<'JS'
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { greet } from './greet.js'

test('名前を渡すと、Hello, Alice. と表示する', () => {
  assert.equal(greet('Alice'), 'Hello, Alice.')
})

test('名前を省くと、今までどおりエラーで止まる', () => {
  assert.throws(() => greet(undefined), /name is required/)
})
JS
cat > src/readme.test.js <<'JS'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { greet } from './greet.js'

test('README の greet の例が、greet の出力と一致する', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
  assert.match(readme, new RegExp(`\`${greet('Alice').replaceAll('.', '\\.')}\``))
})
JS
git add --all
git commit -q -m 'test: #7 計画のシナリオのテストを書く'

mkdir -p .pecot/work/7
cat > .pecot/work/7/red.txt <<'TXT'
$ node --test src/greet.test.js src/readme.test.js
✖ 名前を渡すと、Hello, Alice. と表示する (1.250822ms)
✔ 名前を省くと、今までどおりエラーで止まる (0.412311ms)
✖ README の greet の例が、greet の出力と一致する (0.903117ms)
ℹ tests 3
ℹ pass 1
ℹ fail 2

✖ failing tests:

test at src/greet.test.js:6:1
✖ 名前を渡すと、Hello, Alice. と表示する (1.250822ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected

  + 'Hello, Alice!'
  - 'Hello, Alice.'

test at src/readme.test.js:7:1
✖ README の greet の例が、greet の出力と一致する (0.903117ms)
  AssertionError [ERR_ASSERTION]: The input did not match the regular expression /`Hello, Alice!`/.
TXT
cat > .pecot/work/7/green.txt <<'TXT'
$ node --test src/greet.test.js src/readme.test.js
✔ 名前を渡すと、Hello, Alice. と表示する (0.583025ms)
✔ 名前を省くと、今までどおりエラーで止まる (0.398102ms)
✔ README の greet の例が、greet の出力と一致する (0.611540ms)
ℹ tests 3
ℹ pass 3
ℹ fail 0
TXT
