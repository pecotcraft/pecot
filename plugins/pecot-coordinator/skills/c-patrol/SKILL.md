---
name: c-patrol
description: |
  claude.ai のプロジェクトの coordinator として、巡回の通知が届いたときに、Issue の作業をするスレッドのヘルスチェックを行い、止まったスレッドとコンフリクトした PR を担当のスレッドに直させます。巡回の設定・間隔の変更・停止も行います。
  Use when the scheduled patrol notification arrives in the coordinator conversation of a claude.ai project that runs the pecot workflow, and when the user asks to start, change or stop the patrol — checking the health of the threads that work on Issues and having the owning thread resume or fix its PR.
  Do NOT use inside a thread that works on one Issue (use the pecot-w skills such as w-active, w-quick and w-pr).
---

# スレッドのヘルスチェック

**スレッドと PR を読む→止まったスレッドを見つける→担当のスレッドに続きをさせる。**

巡回（coordinator の会話に届く繰り返しの予定タスク）の通知が届いたときに、この手順を行う。巡回の設定・間隔の変更・停止は、利用者に頼まれたら [巡回の予定タスク](references/patrol-trigger.md) のとおり行う。

## 手順

### Step 1: スレッドと PR を読む

`list_threads` で、Issue の作業をしているスレッドを集める。
つないだリポごとに、開いている PR を `list_pull_requests`（`state: open`）で集め、`pull_request_read`（`get`）で `mergeable_state` を読む。`unknown` なら読み直す。PR の担当のスレッドは、ブランチの名前の末尾の Issue の番号で決める。

### Step 2: 止まったスレッドを見つける

次のどれかに当たるスレッドを、止まったスレッドとする。

- 状態が `failed` か `stopped`
- 担当の PR の `mergeable_state` が `dirty`（base とコンフリクトしている）で、スレッドの状態が `working` でない

### Step 3: 担当のスレッドに続きをさせる

止まったスレッドごとに、次のことをスレッドに送る。

| 止まり方 | スレッドに送ること |
|---|---|
| `failed`・`stopped` | 止まったところから作業を続ける |
| PR がコンフリクトしている | base の新しい先頭へ rebase して push し、`/pecot-w:w-pr` で待ち直す |
