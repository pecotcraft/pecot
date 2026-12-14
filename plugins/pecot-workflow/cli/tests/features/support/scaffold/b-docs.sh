# common.sh の後に source する。追加先の候補の CONTRIBUTING.md を足す
cat > CONTRIBUTING.md <<'MD'
# Contributing

変更は小さな PR にして、テストを `npm test` で通してください。
MD
git add CONTRIBUTING.md
git commit -q -m 'docs: CONTRIBUTING を足す'
git push -q origin main
