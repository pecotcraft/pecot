# common.sh・a-active.sh・w-active.sh の後に source する。#7 の計画のドラフトを、clarify の答えとレビューの指摘を反映し、省略の印をまだ書いていない形で置く

mkdir -p .pecot/tmp/output
cat > .pecot/tmp/output/plan-7.md <<'EOF'
---
owner: "example-org"
repo: "example-app"
issue_number: 7
comment_id: null
---

## Story

利用者は、greet に空の名前や長い名前を渡しても、読める挨拶を見たい。今の greet は、空の名前を渡すと `Hello, .` と表示し、長い名前を渡すと 1 行に収まらない挨拶を表示する。

## Rules

### Rule 1. 名前が空のときは、「名無し」に挨拶する

#### Scenario: 空の名前を渡すと、名無しに挨拶する（コンポーネントテスト）

- **Given** greet を呼べる
- **When** 利用者が `example-app greet ""` を実行する
- **Then** `Hello, 名無し!` と表示される

#### Scenario: 空白だけの名前を渡すと、名無しに挨拶する（コンポーネントテスト）

- **Given** greet を呼べる
- **When** 利用者が `example-app greet "   "` を実行する
- **Then** `Hello, 名無し!` と表示される

#### Scenario: 名前を省くと、名無しに挨拶する（コンポーネントテスト）

- **Given** greet を呼べる
- **When** 利用者が `example-app greet` を実行する
- **Then** `Hello, 名無し!` と表示される

### Rule 2. 名前が 50 文字より長いときは、先頭の 50 文字に切って挨拶する

#### Scenario: 51 文字の名前を渡すと、51 文字目から後ろを切って挨拶する（コンポーネントテスト）

- **Given** 見た目の 1 文字を 1 と数えて 51 文字の名前がある
- **When** 利用者が `example-app greet <51 文字の名前>` を実行する
- **Then** 挨拶の名前が、先頭の 50 文字になる

#### Scenario: 50 文字の名前を渡すと、切らずに挨拶する（コンポーネントテスト）

- **Given** 見た目の 1 文字を 1 と数えて 50 文字の名前がある
- **When** 利用者が `example-app greet <50 文字の名前>` を実行する
- **Then** 挨拶の名前が、渡した 50 文字のままになる

## Questions

### Q1. 長い名前を何文字で切りますか

50 文字。見た目の 1 文字を 1 と数えて 51 文字目から後ろを切り、先頭の 50 文字に挨拶します。
EOF
