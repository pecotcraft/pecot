#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../scaffold/common.sh"

git switch -q -c feat/greet-without-exclamation/7
cat > src/greet.js <<'JS'
export function greet(name) {
  if (name === undefined) throw new Error('name is required')
  return `Hello, ${name}.`
}
JS
git commit -q -am 'feat: #7 greet の出力の感嘆符をピリオドに替える'
sed -i 's/Hello, Alice!/Hello, Alice./' src/greet.test.js
cat >> README.md <<'MD'

`example-app greet Alice` は `Hello, Alice.` と表示します。
MD
git commit -q -am 'docs: #7 README に greet の出力の例を書く'
git push -q -u origin feat/greet-without-exclamation/7

# w-active が実装の前と後に保存した、テストの失敗とパスの出力
mkdir -p .pecot/work/7
cat > .pecot/work/7/red.txt <<'TXT'
$ node --test src/greet.test.js
✖ greet は名前に挨拶する (1.250822ms)
ℹ tests 1
ℹ pass 0
ℹ fail 1

✖ failing tests:

test at src/greet.test.js:6:1
✖ greet は名前に挨拶する (1.250822ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected

  + 'Hello, Alice!'
  - 'Hello, Alice.'
TXT
cat > .pecot/work/7/green.txt <<'TXT'
$ node --test src/greet.test.js
✔ greet は名前に挨拶する (0.583025ms)
ℹ tests 1
ℹ pass 1
ℹ fail 0
TXT
