# common.sh の後に source する。分解のタスク #12 のブランチに、specify の成果物を足す
git switch -q -c feat/breakdown-notifications/12
mkdir -p specs/010-notification-settings
cat > specs/010-notification-settings/spec.md <<'MD'
# 通知の受け取り方の仕様

利用者は、通知の受け取り方（すべて・重要なものだけ・止める）をコマンドで選べる。
MD
git add --all
git commit -q -m 'docs: #12 通知の受け取り方の spec を足す'
git push -q -u origin feat/breakdown-notifications/12
