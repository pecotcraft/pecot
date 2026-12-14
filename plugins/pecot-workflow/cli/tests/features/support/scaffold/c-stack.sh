# common.sh の後に source する。#7 のブランチの上に #8 のブランチを作り、スタックの記録を置く
git switch -q -c feat/greet-without-exclamation/7
sed -i 's/Hello, ${name}!/Hello, ${name}./' src/greet.js
git commit -q -am 'feat: #7 greet の出力の感嘆符をピリオドに替える'
git push -q -u origin feat/greet-without-exclamation/7
PARENT_SHA=$(git rev-parse HEAD)

git switch -q -c feat/greet-example/8
cat >> README.md <<'MD'

`example-app greet Alice` は `Hello, Alice.` と表示します。
MD
git commit -q -am 'docs: #8 README に greet の挨拶の例を足す'
git push -q -u origin feat/greet-example/8

mkdir -p .pecot/state
printf '%s %s %s' feat/greet-without-exclamation/7 "$PARENT_SHA" example-org/example-app#7 > .pecot/state/.pecot-base
