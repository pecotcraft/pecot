---
name: c-patrol
description: |
  claude.ai のプロジェクトの coordinator として、巡回の通知が届いたときに、Issue の作業をするスレッドのヘルスチェックを行い、停止したスレッドとコンフリクトした PR を担当のスレッドに直させます。巡回の設定・時刻の変更・停止も行います。
  Use each time the scheduled patrol notification arrives in the coordinator conversation of a claude.ai project that runs the pecot workflow, and when the user asks to start, change or stop the patrol — checking the health of the threads that work on Issues and having the owning thread resume or fix its PR.
  Do NOT use inside a thread that works on one Issue (use the pecot-w skills such as w-active, w-quick and w-pr).
when_to_use: "巡回の通知が届いた、停止したスレッドを再開させたい、巡回を設定・停止したい、巡回の時刻を変えたい"
---

# スレッドのヘルスチェック

**届いた文を見分ける→スレッドと PR を読む→停止したスレッドを見つける→担当のスレッドに続きをさせる。**

巡回（coordinator の会話に届く繰り返しの予定タスク）の通知が届くたびに、Step 1 から手順を行い、そのターンに読んだスレッドと PR をもとに判断する。前の巡回の後にスレッドの状態と PR の `mergeable_state` は変わるので、前の巡回に読んだスレッドと PR の状態では停止したスレッドを見つけられない。

## 手順

### Step 1: 届いた文を見分ける

利用者が巡回を始める・止める・時刻を変えるよう頼んだなら、[巡回の予定タスク](references/patrol-trigger.md) を読み、そのとおりに予定タスクを設定・変更・停止して、このスキルを終える。巡回を始める依頼は、以後の巡回の通知を定期に届けさせる依頼なので、予定タスクを設定する。そのターンにスレッドと PR を読んでも、次からの巡回は始まらない。

巡回の通知の「Skill ツールで `pecot-c:c-patrol` を呼ぶ」と、停止したスレッドの再開などのほかの依頼は、Step 2 へ進む。

### Step 2: スレッドと PR を読む

`list_threads` で、Issue の作業をしているスレッドを集める。
つないだリポごとに、開いている PR を `list_pull_requests`（`state: open`）で集める。
スレッドの状態にかかわらず毎回、PR ごとに `pull_request_read`（`get`）で `mergeable_state` を読む。`unknown` なら読み直す。
PR の一覧と `mergeable_state` は、`list_threads` の `include_pull_requests` で返る PR でなく、この 2 つのツールで読む。PR の担当のスレッドはブランチの名前の末尾の Issue の番号で決める。

### Step 3: 停止したスレッドを見つける

次のどれかに当たるスレッドを、停止したスレッドとする。

- 状態が `failed` か `stopped`
- 担当の PR の `mergeable_state` が `dirty`（base とコンフリクトしている）で、スレッドの状態が `working` でない

### Step 4: 担当のスレッドに続きをさせる

停止したスレッドごとに、次のことをスレッドに送る。

| 状態 | スレッドに送ること |
|---|---|
| `failed`・`stopped` | 作業が止まったところから続ける |
| PR がコンフリクトしている | base の新しい先頭へ rebase して push し、`/pecot-w:w-pr` で待ち直す |
