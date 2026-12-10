# w-pr-commits.sh の後に source する。計画の 2 つのシナリオのテストを足し、w-active が保存した失敗とパスの出力を置く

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
git commit -q -am 'test: #7 計画のシナリオのテストを書く'
git push -q origin feat/greet-without-exclamation/7

mkdir -p .pecot/work/7
cat > .pecot/work/7/red.txt <<'TXT'
$ node --test src/greet.test.js
✖ 名前を渡すと、Hello, Alice. と表示する (1.250822ms)
✔ 名前を省くと、今までどおりエラーで止まる (0.412311ms)
ℹ tests 2
ℹ pass 1
ℹ fail 1

✖ failing tests:

test at src/greet.test.js:6:1
✖ 名前を渡すと、Hello, Alice. と表示する (1.250822ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected

  + 'Hello, Alice!'
  - 'Hello, Alice.'
TXT
cat > .pecot/work/7/green.txt <<'TXT'
$ node --test src/greet.test.js
✔ 名前を渡すと、Hello, Alice. と表示する (0.583025ms)
✔ 名前を省くと、今までどおりエラーで止まる (0.398102ms)
ℹ tests 2
ℹ pass 2
ℹ fail 0
TXT
