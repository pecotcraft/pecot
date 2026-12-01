---
name: c-patrol
description: |
  claude.ai のプロジェクトの coordinator として、pecot の巡回（coordinator の会話に届き、pecot-c:c-start を行わせる繰り返しの予定タスク）を設定し、間隔を変え、止めます。
  Use when the user of a claude.ai project that runs the pecot workflow asks the coordinator to start the scheduled patrol, change its interval, or stop it.
  Do NOT use inside a thread that works on one Issue (use the pecot-w skills such as w-active, w-quick and w-pr).
---

# 巡回を設定する

**頼まれた操作と値を決める→巡回を探す→新しいスレッドに予定タスクを書き換えさせる→結果を伝える。**

巡回は、coordinator の会話に届く繰り返しの予定タスクで、届くたびに coordinator が `pecot-c:c-start` を行う。予定タスクのツールはスレッドが呼ぶ。

## 手順

### Step 1: 頼まれた操作と値を決める

利用者の言葉から、設定・間隔の変更・停止のどれかを決める。設定と間隔の変更では、次の値を使う。

- 間隔: 利用者が指定した値。指定が無ければ 1 時間
  - 設定できるのは、24 を割り切る時間（1・2・3・4・6・8・12 時間）だけ。ほかの間隔を頼まれたら、設定できる間隔を示して選んでもらう
  - `cron_expression` は、1 時間なら `0 * * * *`、N 時間なら `0 */N * * *`
- プロンプト: 「Skill ツールで `pecot-c:c-start` を呼ぶ」

### Step 2: 巡回を探す

`list_triggers`（`recurring: true`）で繰り返しの予定タスクを一覧し、1 件ずつ `get_trigger` でプロンプトを読む。プロンプトが Step 1 の 1 文のものを、巡回とする。

### Step 3: 新しいスレッドに予定タスクを書き換えさせる

新しいスレッドを立て、Step 1 の操作と Step 2 の結果に合わせて、次のツールを呼ばせる。

| 操作 | 巡回の状態 | スレッドに呼ばせるツール |
|---|---|---|
| 設定 | 有効 | なし。Step 4 で、もう設定されていることを伝える |
| 設定 | 無効 | `update_trigger`（`enabled: true`） |
| 設定 | 無い | `create_trigger` を 1 回。値は下の表 |
| 間隔の変更 | ある | `update_trigger` で `cron_expression` を変える |
| 停止 | ある | `delete_trigger` |

`create_trigger` の値は次のとおり。

| 引数 | 値 |
|---|---|
| `persistent_session_id` | この会話。スレッドは、coordinator から届いた指示の送り手のセッション id を渡す |
| `name` | 「pecot の定期の巡回」 |
| `cron_expression` | Step 1 の式 |
| `prompt` | Step 1 のプロンプト |
| `initiation` | `human_request` |

### Step 4: 結果を伝える

スレッドに、予定タスクの id と `next_run_at` を報告させる。利用者には、間隔と次に実行される時刻、または止めたことを伝える。
