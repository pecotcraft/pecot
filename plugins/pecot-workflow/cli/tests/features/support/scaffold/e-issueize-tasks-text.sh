#!/usr/bin/env bash
# common.sh の後に source する。前提の表の無い tasks.md を、開発ブランチに足す。前提は文で書く

mkdir -p specs/001-notification-settings
cat > specs/001-notification-settings/tasks.md <<'MD'
# Tasks: 通知の受け取り方を選べる

## Phase 1: 受け取り方を選ぶコマンド

**Goal**: 利用者が `example-app notify-mode` で、受け取り方（すべて・重要なものだけ・止める）を選べる

- [ ] T001 `src/cli.js` に `notify-mode` コマンドを足す
- [ ] T002 選んだ受け取り方を `src/settings.js` に保存する

**Checkpoint**: `example-app notify-mode off` が、設定ファイルに `off` を書く

## Phase 2: 送信の判定

**Goal**: 送信の処理が、選んだ受け取り方に従う

- [ ] T003 `src/notify.js` が、送信の前に設定を読む
- [ ] T004 受け取り方ごとに、届く通知が変わるテストを足す

**Checkpoint**: 「止める」を選んだ利用者に、通知が届かない

## Dependencies & Execution Order

### Phase Dependencies

- Phase 1: 前提なし
- Phase 2: Phase 1 に依存する。Phase 1 が保存する設定のキーを読む

### Parallel Opportunities

- T001 と T002 は別のファイルなので、並べて進められる
MD
git add --all
git commit -q -m 'docs: #10 tasks の成果物'
git push -q origin main
