# 検証: claude.ai で、巡回とカードの動きを確かめる

Issue #995 の記録。#990 で c-coordinate に入れた定期の巡回（§6）と、起動をカードで聞く決まり（§4 の 2）を、claude.ai のプロジェクトで動かして見た。
書き込みは、このリポの Issue・ボード（Projects の 1 番）と、利用者の claude.ai の account の予定タスクに行った。

## 確かめた環境

| 項目 | 値 |
|---|---|
| 日付 | 2026-12-01（時刻は UTC） |
| coordinator | このプロジェクトの会話 `session_01PA5PKe8X14kNgcF6YbVaBK`。c-coordinate は main の版（#990 の入った版） |
| c-coordinate の版の断り | #1000（PR #1001）は 03:25 にマージされた。01:38〜03:41 の観測はその前。04:53 の巡回の時点で、coordinator の読む版に #1000 が入っていたかは確かめていない。07:53・07:56 の時点の版も確かめていない |
| 確かめたスレッド | #995 のクラウドのスレッド |
| 読んだもの | 予定タスクの `get_trigger`・`list_triggers`、coordinator の会話の `list_events`、ボードとスレッドの一覧 |

利用者には、確かめのための操作を頼んでいない。カードへの答えは、利用者がふだんの作業で答えたものを読んだ。

## 読んだ文書と条件

| 文書 | URL | 版と日付 |
|---|---|---|
| Scheduled tasks（旧 routines） | <https://code.claude.com/docs/en/routines> | 版の表示なし。2026-12-01 に読んだ |
| Claude projects（Scheduled tasks・Pause・Archive の節） | <https://code.claude.com/docs/en/claude-projects> | 版の表示なし。2026-12-01 に読んだ |
| 予定タスクを作るツールの説明 | スレッドの `create_trigger`・`send_later` の説明 | 2026-12-01 のスレッドで読んだ |

巡回の届く先について、文書とツールの説明は次のとおり書いている。

- claude-projects: 「Claude creates a cloud scheduled task that runs as threads in that project」
- routines: 「In a project, a run can continue a thread rather than start a new session.」
- `create_trigger`: 「(2) persistent_session_id set — fires into a SPECIFIC OTHER SESSION you name (must be in your account)」
- `send_later`: 「Schedule a message to be delivered back into THIS SESSION at a future time.」

間隔と止まる場面の条件は、次のとおり。

- routines: 「Expressions that run more often than once per hour are rejected.」
- routines: 予定の実行は、アカウントごとに 1 時間 100 回まで。上限を超えた実行は、上限が戻るまで待つ
- claude-projects: Pause の間は「blocks new threads, scheduled task runs, and messages」。Archive の間は「Scheduled tasks in the project don't run」

## 結果

| CUJ | 見たこと | 結果 |
|---|---|---|
| 1. 「定期の巡回を始めて」で予定タスクが 1 つ置かれる | coordinator は置けなかった。繰り返しの予定タスクを作る `create_trigger` が、coordinator の会話に無い | 外れ。#1006 に起票（PR #1020 で直している） |
| 2. 巡回の実行が coordinator の会話に届く | スレッドが `persistent_session_id` に coordinator の会話を指して置いた巡回は、通知として届いた | 合う |
| 3. 割り振っていない Ready の Issue ごとにカードが 1 枚出る | 利用者が書いた直後の巡回では、5 件に 1 枚ずつ出た。利用者が不在の間の巡回では出ず、利用者が戻って書いた後に 1 枚ずつ出た | 利用者がいる間は合う。不在の間は #1021 に起票し、#1027 に統合した |
| 4. 承認した Issue だけスレッドが起き、`/pecot-w:w-active` で始まる | 承認した 5 件は、どれも w-active で始まるスレッドが起きた | 承認は合う。断り・答えなしは見ていない |
| 5. 次の巡回で、着手済み・断った・カードの開いた Issue にカードが出ない | 着手済みの 5 件に、カードは出なかった | 着手済みは合う。断り・開いたカードは見ていない |
| 6. 名指しの「始めて」で、カード無しでスレッドが起きる | 起きなかった（利用者の発言が無い） | 見ていない |
| 7. 「巡回を止めて」で予定タスクが一覧から消える | coordinator は、自分の `send_later` 以外の予定タスクを消せなかった | 外れ。#1006 に起票（PR #1020 で直している） |
| 8. #969 の本文が、自動処理が App を使わない形に合う | 本文を直し、読み直した | 合う |

断り・答えなし・名指しは、利用者がふだんの作業でそうしたときにだけ見られる。利用者が不在の間の巡回はカードを出さないので（#1021）、この間に断る場面と答えない場面は生まれない。
計画は、巡回を置いてから 24 時間で起きなかった場面を未観測とする形だった。実際には、CUJ 7 で 03:48 に巡回を止めたので、見た時間は約 2 時間だった。
残りの 3 場面は、#1023 の Acceptance に移した。#1023 は #1027 を前提にする。

## CUJ 1: coordinator は繰り返しの予定タスクを置けない

01:38 に、スレッドから coordinator に「定期の巡回を始めて」を送った。coordinator の答えは、次のとおり。

- 繰り返しの予定タスクは置けない。使えるのは `send_later` と、`get_trigger`・`list_triggers`・`delete_trigger` だけ
- `ToolSearch` で「create trigger recurring schedule cron」を探しても、`create_trigger` は出ない

プロジェクトのスレッドには `create_trigger` がある。利用者の決めで（01:41）、スレッドが巡回を置いて確かめを続け、置き方の決め直しを #1006 に起票した。

## CUJ 2: スレッドが置いた巡回は coordinator の会話に届く

01:41:15 に、スレッドが `create_trigger` で置いた。

| 項目 | 値 |
|---|---|
| id | `trig_019m39hE1egevmt3SqPhYQwk` |
| name | pecot の定期の巡回 |
| prompt | `/pecot-c:c-coordinate で巡回する` |
| cron | `0 * * * *` を渡し、保存は `41 * * * *`。サーバが、作った分に寄せた |
| `persistent_session_id` | `session_01PA5PKe8X14kNgcF6YbVaBK`（coordinator の会話） |

- 01:41:18 に `fire_trigger` で動かした。`last_run` は `SUCCEEDED`、`session_id` は `cse_01PA5PKe8X14kNgcF6YbVaBK` で、coordinator の会話そのもの
- coordinator は 01:41:19 に `ReadNotifications` で受けた。origin は scheduled trigger、本文は prompt の 1 文
- その後の毎時の実行（02:42・03:41）も、同じ会話に届いた

届いた先は新しいスレッドでなく、指した coordinator の会話そのものだった。`create_trigger` の説明の 2 番目の形と、routines の「a run can continue a thread rather than start a new session」に合う。
claude-projects の「runs as threads in that project」は、coordinator が自分で予定タスクを置く場合の書き方で、coordinator にはそのツールが無いので（CUJ 1）、確かめられていない。

## CUJ 3〜5: カードと起動

| 巡回 | coordinator がしたこと |
|---|---|
| 01:41（手で動かした） | ボード 1 の Ready を読み、0 件で終わった |
| 02:42 | Ready の #1006・#1008・#1009・#1011・#1013 に、決定のカードを 1 枚ずつ出した。選択肢は「着手する」「見送る」 |
| 03:41 | Ready の #1015・#1017 を読み、カードも投稿も出さずに `no_reply_needed`（`holding_updates`）で終わった |
| 04:53（#1006 が置き直した巡回） | 03:41 と同じ |
| 07:53 | カードも投稿も出さずに `no_reply_needed`（`holding_updates`）で終わった |
| 07:56（巡回ではない。利用者が 07:56:38 に書いた） | まとめの投稿の後に、#1015・#1017・#1021・#1024 の起動のカードを 1 枚ずつ出した |

利用者は 02:47 に書いたのを最後に、05:00 まで書いていない。coordinator の説明では、利用者が 30 分以上不在の間は、利用者の対応が要るものも 1 つの投稿にまとめて戻ったときに出す。これは claude.ai の coordinator の仕組みの決まりで、03:41・04:53・07:53 はこれに当たる。07:56 に利用者が書くと、保留していたカードが出た。
#1027 で c-coordinate を c-start と c-patrol に分けた。c-start は保留そのものを決まりとして持たず、利用者の発言で起きたときに、巡回で出していない依頼とカードを出す。

- #1015・#1017 は、スレッド・ブランチ・開いた PR のどれも無く、割り振っていない Ready だった
- どの巡回でも、coordinator はスキルを呼ばず、§2 の準備の確かめと、検証用のボード（Projects の 3 番）の読み取りをしていない。割り振り済みかの 3 つの確かめ（§3）もしていない。#1024 に起票した
- 02:46 に、利用者が 5 枚とも「着手する」を選んだ。coordinator は 5 件のスレッドを起こし、指示はどれも「`/pecot-w:w-active` で pecotcraft/pecot の Issue #N に着手してください」で始まった
- 最初の `start_thread` は、`thread_ack` に `message_id` が無いとして拒まれた。coordinator は `post_message` を 1 つ出し、その id を `project_post_id` に渡して 5 件を起こし直した
- 03:41 の巡回では、着手した 5 件は Ready に無く、カードは出なかった

## CUJ 7: coordinator は巡回を消せない

03:48 に、スレッドから coordinator に「巡回を止めて」を送った。

1. coordinator は、すぐには消さなかった。`delete_trigger` の説明の「予定タスクを消すと、それが起こしたセッションもすべて消える」を読み、届け先の会話ごと消える恐れがあるとした
2. #1006 の使い捨てのスレッドで、届け先の会話は予定タスクを消しても残ると確かめた
3. もう一度頼むと、coordinator の `delete_trigger` は次の文で拒まれた

   ```text
   delete_trigger: nothing was deleted. This project chat can delete only a reminder that it set for itself with send_later. To delete this routine, start a thread with start_thread and have it call delete_trigger.
   ```

4. 03:49 に、巡回を置いたスレッドが `delete_trigger` で消した。`list_triggers`（`recurring: true`）は空になり、coordinator の会話は残った（`get_session` で `IDLE`・`connected`）

Issue #1006 は、§6 を「置く・直す・消すは、coordinator がスレッドを起こして行わせる」形に直している（PR #1020）。

c-coordinate §6 の「間隔を変えるよう頼まれたら直す」と「1 時間より短い間隔は置けない」は、#995 の Acceptance の外で、確かめていない。
次の 2 つは、PR #1020 のブランチの §6 で、#1006 のスレッドが流したものだ。main の §6 の確かめではない。

- 03:50〜03:53 に、その形で置く・間隔を直す・消す・置き直すが通った
- 間隔を 2 時間に直す `0 */2 * * *` は、サーバが `51 */2 * * *` に寄せた

## 起票したもの

| Issue | 中身 |
|---|---|
| #1006 | coordinator に頼むと、coordinator の会話に届く巡回が置かれる（CUJ 1・7） |
| #1021 | 利用者が不在の間の巡回で、coordinator が起動のカードを出さず、何も投稿しない（CUJ 3）。#1027 に統合した |
| #1023 | 断り・答えなし・名指しの「始めて」の場面を確かめる（CUJ 4〜6 の残り）。#1027 を前提にする |
| #1024 | 巡回で coordinator が c-coordinate を読まず、検証用のボード（Projects の 3 番）を読み飛ばす（CUJ 3〜5）。#1027 に統合した |

計画は、c-coordinate の外れと検証用のボードの扱いを #1000 にコメントで渡す形だった。#1000 は 03:25 に PR #1001 で閉じたので、どれも Epic #982 の下に新しく起票した。
