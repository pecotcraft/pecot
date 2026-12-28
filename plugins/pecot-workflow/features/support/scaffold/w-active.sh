# common.sh・a-active.sh の後に source する。#7 のブランチを作って push し、そのブランチに居る

git switch -q -c feat/greet-empty-and-long-name/7
git push -q -u origin feat/greet-empty-and-long-name/7

# clarify の答えを書き、レビューを受けた後の計画の下書き。空白だけの名前のシナリオは、レビューの問いの答えを待っている
mkdir -p .pecot/tmp/output
cat > .pecot/tmp/output/plan-7.md <<'PLAN'
---
owner: "example-org"
repo: "example-app"
issue_number: 7
comment_id: null
---

## Story

利用者は、名前を渡して挨拶を表示したい。今の greet は、空の名前を渡すと `Hello, .` と表示し、長い名前を渡すと 1 行に収まらない挨拶を表示する。

## Rules

### 機能要件

#### Rule 1. 新規: greet は、空の名前を渡されると、「名無し」に挨拶する

##### Scenario: 空の名前を渡すと、「名無し」に挨拶する

- **Given** example-app に、greet がある
- **When** 利用者が空の名前で greet を呼ぶ
- **Then** `Hello, 名無し!` が返る

#### Rule 2. 新規: greet は、長い名前を渡されると、先頭の 50 文字に挨拶する

##### Scenario: 51 文字の名前を渡すと、先頭の 50 文字に挨拶する

- **Given** example-app に、greet がある
- **When** 利用者が 51 文字の名前で greet を呼ぶ
- **Then** 先頭の 50 文字への挨拶が返る

##### Scenario: 50 文字の名前を渡すと、50 文字の名前に挨拶する

- **Given** example-app に、greet がある
- **When** 利用者が 50 文字の名前で greet を呼ぶ
- **Then** 50 文字の名前への挨拶が返る

## Questions

### Q1. 長い名前を何文字で切りますか

50 文字。見た目の 1 文字を 1 と数えて 51 文字目から後ろを切り、先頭の 50 文字に挨拶します。

## Implementation

なし
PLAN
