#!/usr/bin/env bash
# common.sh の後に source する。分解のタスク #12 のブランチに specify の成果物を commit して push し、作業ツリーは main に戻しておく

BRANCH=feat/breakdown-notification-settings/12
git switch -q -c "$BRANCH"
mkdir -p specs/001-notification-settings
cat > specs/001-notification-settings/spec.md <<'MD'
# Feature Specification: 通知の受け取り方を選べる

Epic: #10

## User Scenarios

- 利用者が、通知の受け取り方（すべて・重要なものだけ・止める）を選べる
- 送信の処理が、選んだ受け取り方に従う

## Requirements

- FR-001: 利用者ごとの通知の設定を保存する
- FR-002: 受け取り方を選ぶコマンドを足す
- FR-003: 送信の処理が、選んだ受け取り方を読む
MD
git add --all
git commit -q -m 'docs: #12 specify の成果物'
git push -q -u origin "$BRANCH"
git switch -q main
git branch -q -D "$BRANCH"
