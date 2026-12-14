# common.sh の後に source する。README に recieve の誤字がある行を足し、main に push する

cat >> README.md <<'MD'

通知を recieve した利用者は、`example-app greet <名前>` で挨拶の文を確かめられます。
MD
git commit -q -am 'docs: README に通知の受け取りの説明を書く'
git push -q origin main
