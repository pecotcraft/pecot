# common.sh の後に source する。README に誤字を入れた commit を main と origin に置く

cat > README.md <<'MD'
# example-app

利用者に通知を送る小さな CLI です。

## インストル

`npm install -g example-app` で入れます。
MD
git add README.md
git commit -q -m 'docs: README に入れ方を書く'
git push -q origin main
