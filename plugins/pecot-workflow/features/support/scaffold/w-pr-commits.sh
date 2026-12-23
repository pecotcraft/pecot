# common.sh の後に source する。ブランチがあれば、その上に積む。#7 のブランチに、greet の出力と README を変える 2 つの commit を作って push する

git switch -q feat/greet-without-exclamation/7 2>/dev/null || git switch -q -c feat/greet-without-exclamation/7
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
