#!/usr/bin/env bash
# common.sh の後に source する。前提の表のある tasks.md を、開発ブランチに足す

mkdir -p specs/001-notification-settings
cat > specs/001-notification-settings/tasks.md <<'MD'
# Tasks: 通知の受け取り方を選べる

## Phase 1: 受け取り方を選ぶコマンド

**Goal**: 利用者が `example-app notify-mode` で、受け取り方（すべて・重要なものだけ・止める）を選べる

- [ ] T001 `src/cli.js` に `notify-mode` コマンドを足す
- [ ] T002 選んだ受け取り方を `src/settings.js` に保存する
- [ ] T003 `notify-mode` に、すべて・重要なものだけ・止める以外の値を渡すとエラーにする

**Checkpoint**: `example-app notify-mode off` が、設定ファイルに `off` を書く

## Phase 2: 送信の判定

**Goal**: 送信の処理が、選んだ受け取り方に従う

- [ ] T004 `src/notify.js` が、送信の前に設定を読む
- [ ] T005 「重要なものだけ」を選んだ利用者に、重要でない通知を送らない
- [ ] T006 受け取り方ごとに、届く通知が変わるテストを足す

**Checkpoint**: 「止める」を選んだ利用者に、通知が届かない

## Phase 3: リリースした CLI での確認

**Goal**: リリースした CLI で、受け取り方の選択が効くことを確かめる

- [ ] T007 リリースした CLI で、3 つの受け取り方を順に選んで確かめる
- [ ] T008 確かめた手順と結果を `docs/notify-mode.md` に書く
- [ ] T009 README の使い方の節に `notify-mode` を足す

**Checkpoint**: 確認の結果が、手順書に残る

## Dependencies & Execution Order

### Phase Dependencies

| Phase | 前提 | 種類 | 理由 |
|---|---|---|---|
| 2 | 1 | スタック可 | Phase 2 の処理が、Phase 1 で保存する設定のキーを読む |
| 3 | 2 | スタック不可 | リリースした CLI は、開発ブランチに入った変更から作られる |
MD
git add --all
git commit -q -m 'docs: #10 tasks の成果物'
git push -q origin main
