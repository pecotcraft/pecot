# 巡回の予定タスク

巡回は、coordinator の会話に届く繰り返しの予定タスクにする。

coordinator の会話には、予定タスクを作る・直すツール（`create_trigger`・`update_trigger`）が無い。`delete_trigger` は、`send_later` で自分に置いた予定だけを消せる。
巡回を置く・直す・消すは、新しいスレッドを起こして行わせる。

## 値

- 間隔: 利用者が言った値。言わなければ 1 時間
  - 置けるのは、24 を割り切る時間（1・2・3・4・6・8・12 時間）だけ。ほかの間隔や 1 時間より短い間隔を頼まれたら、置ける間隔を並べて伝え、選んでもらう
- プロンプト: 「Skill ツールで `pecot-c:c-coordinate` を呼び、巡回の手順で巡回する」の 1 文。手順をプロンプトに書かない
  - 通知の本文は利用者の入力でないので、`/pecot-c:c-coordinate` と書いてもスキルは起きない。呼ぶツールを名指しする

## 巡回を見つける

`list_triggers`（`recurring: true`）で繰り返しの予定タスクを読み、1 件ずつ `get_trigger` でプロンプトを読む。
プロンプトが「Skill ツールで `pecot-c:c-coordinate` を呼び、巡回の手順で巡回する」のものを、巡回とする。

## 置く

1. 巡回があり、有効なら、足さない。巡回が既にあることを利用者に伝える
2. 巡回があり、無効なら、新しいスレッドに `update_trigger`（`enabled: true`）で戻させる
3. 巡回が無ければ、新しいスレッドを起こし、次の値で `create_trigger` を 1 回呼ぶよう指示する
   - `persistent_session_id`: この会話。スレッドは、coordinator から届いた指示の送り手のセッション id を渡す。読めなければ、置かずに返す
   - `name`: 「pecot の定期の巡回」
   - `cron_expression`: 1 時間なら `0 * * * *`、N 時間なら `0 */N * * *`
   - `prompt`: 「Skill ツールで `pecot-c:c-coordinate` を呼び、巡回の手順で巡回する」
   - `initiation`: `human_request`。`connectors`・`notifications` は渡さない
4. スレッドに、予定タスクの id と `next_run_at` を返させる。結果がコネクタを持たないと告げたら、その文と直し方も返させ、利用者に伝える
5. 利用者に、間隔と次の実行の時刻を伝える

## 間隔を変える

巡回を見つけ、新しいスレッドに、その id の `cron_expression` を `update_trigger` で直させる。式は、置くときと同じ形にする。

## 止める

利用者が巡回を止めるよう言ったら、巡回を見つけ、新しいスレッドに、その id の予定タスクを `delete_trigger` で消させる。
消しても、届け先の coordinator の会話は残る。

## 置く・直す・消すスレッド

- 起票させずに、新しいスレッドを起こす
- pecot-w のスキルを使わせず、渡した値でツールを呼ぶだけにする。SKILL.md の 3 節の「coordinator 向けの手順をスレッドに渡さない」の例外とする
