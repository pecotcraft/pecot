# common.sh の後に source する。#20 のブランチに README の commit を push し、main に戻る

git switch -q -c feat/readme-overview/20
cat >> README.md <<'MD'

## 概要

example-app は、利用者に通知を送る CLI です。
MD
git commit -q -am 'docs: #20 README の冒頭に概要を足す'
git push -q -u origin feat/readme-overview/20
git switch -q main
