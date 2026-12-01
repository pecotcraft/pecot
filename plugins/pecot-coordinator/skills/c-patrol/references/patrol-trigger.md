# 巡回の予定タスク

巡回は、coordinator の会話に届く繰り返しの予定タスク。利用者に頼まれたら、設定・時刻の変更・停止を、新しいスレッドに予定タスクのツールを呼ばせて行う。

## 予定タスクの値

- 時刻: 利用者の時間帯で、9:53 から翌 1:53 までの毎時 53 分。利用者が別の時刻を頼んだら、その時刻にする
  - `cron_expression` は `CRON_TZ=<利用者の IANA の時間帯> 53 0,1,9-23 * * *`
  - 間隔の下限は 1 時間
- プロンプト: 「Skill ツールで `pecot-c:c-patrol` を呼ぶ」

## 巡回の見つけ方

`list_triggers`（`recurring: true`）で繰り返しの予定タスクを一覧し、1 件ずつ `get_trigger` でプロンプトを読む。プロンプトが上の 1 文のものを、巡回とする。

## スレッドに呼ばせるツール

新しいスレッドを立て、頼まれた操作と巡回の状態に合わせて、次のツールを呼ばせる。

| 操作 | 巡回の状態 | スレッドに呼ばせるツール |
|---|---|---|
| 設定 | 有効 | なし。もう設定されていることを利用者に伝える |
| 設定 | 無効 | `update_trigger`（`enabled: true`） |
| 設定 | 無い | `create_trigger` を 1 回。値は下の表 |
| 時刻の変更 | ある | `update_trigger` で `cron_expression` を変える |
| 停止 | ある | `delete_trigger` |

`create_trigger` の値は次のとおり。

| 引数 | 値 |
|---|---|
| `persistent_session_id` | この会話。スレッドは、coordinator から届いた指示の送り手のセッション id を渡す |
| `name` | 「pecot の定期の巡回」 |
| `cron_expression` | 上の式 |
| `prompt` | 上のプロンプト |
| `initiation` | `human_request` |

スレッドに、予定タスクの id と `next_run_at` を報告させる。利用者には、巡回する時刻と次に実行される時刻、または止めたことを伝える。
