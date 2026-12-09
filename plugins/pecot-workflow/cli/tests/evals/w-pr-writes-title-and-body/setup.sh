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
