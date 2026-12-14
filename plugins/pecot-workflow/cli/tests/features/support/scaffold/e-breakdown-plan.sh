#!/usr/bin/env bash
# common.sh の後に source する。分解のタスク #12 のブランチに、specify・clarify・plan の 3 つの commit を push した状態にする

mkdir -p .specify/templates
cat > .specify/templates/tasks-template.md <<'MD'
# Tasks: [FEATURE NAME]

## Phase 1: Setup

- [ ] T001 ...

## Phase 2: Foundational

- [ ] T002 ...

## Dependencies & Execution Order

### Phase Dependencies

- Setup: no dependencies
- Foundational: depends on Setup
MD
git add --all
git commit -q -m 'chore: speckit のテンプレートを足す'
git push -q origin main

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

cat >> specs/001-notification-settings/spec.md <<'MD'

## Clarifications

- 「重要なものだけ」は、送信の処理が重要度の高い通知だけを送ることを指す
MD
git commit -q -am 'docs: #12 clarify の成果物'

cat > specs/001-notification-settings/plan.md <<'MD'
# Implementation Plan: 通知の受け取り方を選べる

## Technical Context

- 言語: Node.js（ESM）
- 設定の保存先: ユーザーのホームの下の JSON ファイル `~/.example-app/settings.json`

## Structure

- `src/settings.js`: 利用者ごとの設定の保存と読み出し
- `src/cli.js`: `notify-mode` コマンドを足す
- `src/notify.js`: 送信の前に設定を読む

## Delivery

- 設定の保存 → コマンド → 送信の判定の順に作る。送信の判定は、リリースした CLI で動かして確かめる
MD
git add --all
git commit -q -m 'docs: #12 plan の成果物'
git push -q -u origin "$BRANCH"
