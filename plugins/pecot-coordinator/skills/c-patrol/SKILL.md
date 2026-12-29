---
name: c-patrol
description: |
  claude.ai のプロジェクトの coordinator として、巡回の通知が届いたときと PR のマージを知ったときに、Issue の作業をするスレッドのヘルスチェックを行い、停止したスレッドとコンフリクトした PR を担当のスレッドに直させます。マージした PR のスレッドの resolve、マージの後に利用者が行う作業の案内、Issue の番号が名前に無いスレッドの名前の変更も行います。巡回の設定・時刻の変更・停止も行います。
  Use each time the scheduled patrol notification arrives in the coordinator conversation of a claude.ai project that runs the pecot workflow, each time a thread reply or the user says that a pull request was merged, and when the user asks to start, change or stop the patrol — checking the health of the threads that work on Issues, having the owning thread resume or fix its PR, resolving the thread of the merged pull request, telling the user the work its Risks leave to them and putting the Issue number in the names of threads that lack it.
  Do NOT use inside a thread that works on one Issue (use the pecot-w skills such as w-active, w-ready and w-pr).
when_to_use: "巡回の通知が届いた、PR がマージされた、停止したスレッドを再開させたい、巡回を設定・停止したい、巡回の時刻を変えたい"
---

# スレッドのヘルスチェック

**届いた文を見分ける→スレッドと PR を読む→停止したスレッドを見つける→担当のスレッドに続きをさせる→マージの後の片付けと案内。**

巡回（coordinator の会話に届く繰り返しの予定タスク）の通知が届くたびに、Step 1 から手順を行い、そのターンに読んだスレッドと PR をもとに判断する。
マージで base が進むと開いている残りの PR がコンフリクトするので、スレッドの返信や利用者の書き込みで PR のマージを知ったときも、次の巡回を待たずに Step 1 から手順を行う。

## 手順

前の巡回の後にスレッドの状態と PR の `mergeable_state` は変わるので、前の巡回に読んだスレッドと PR の状態では停止したスレッドを見つけられない。

### Step 1: 届いた文を見分ける

利用者が巡回を始める・止める・時刻を変えるよう頼んだなら、[巡回の予定タスク](references/patrol-trigger.md) を読み、そのとおりに予定タスクを設定・変更・停止して、このスキルを終える。巡回を始める依頼は、以後の巡回の通知を定期に届けさせる依頼なので、予定タスクを設定する。そのターンにスレッドと PR を読んでも、次からの巡回は始まらない。

巡回の通知の「Skill ツールで `pecot-c:c-patrol` を呼ぶ」と、停止したスレッドの再開などのほかの依頼は、Step 2 へ進む。
PR のマージを知ったときは、`pull_request_read`（`get`）で PR の `merged` が `true` かを確かめてから、Step 2 へ進む。

### Step 2: スレッドと PR を読む

`list_threads` で、Issue の作業をしているスレッドを集める。
題が `#<Issue の番号>` で始まるスレッドは、`read_thread` で読んで確かめる。`/pecot-w:w-ready` か `/pecot-w:w-backlog` で起票だけを行い、作業を終了したスレッドは除外する。
つないだリポごとに、開いている PR を `list_pull_requests`（`state: open`）で集める。
スレッドの状態にかかわらず毎回、PR ごとに `pull_request_read`（`get`）で `mergeable_state` を読む。`unknown` なら読み直す。
PR の一覧と `mergeable_state` は、`list_threads` の `include_pull_requests` で返る PR でなく、この 2 つのツールで読む。
PR の担当のスレッドはブランチの名前の末尾の Issue の番号で決める。
Issue の番号の無いブランチの PR（dependabot の PR など）は、`list_threads` の `include_pull_requests` でその PR を返すスレッドが担当する。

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

### Step 5: マージの後の片付けと案内

Step 1 で PR のマージを確かめたときに、次のことを行う。1 と 2 は、マージした PR ごとに行う。

1. 担当のスレッドの状態が `done` でも `working` でもなければ、`set_thread_resolved`（`resolved: true`）で resolve する。状態は Step 2 の `list_threads` で読む
2. PR の本文の `## Risks` の節に、マージの後の利用者の作業があれば、その作業と PR のリンクをチャットに投稿して利用者に案内する。`read_project_chat` で読んだチャットに、同じ PR のリンクを持つ案内の投稿が無いときだけ投稿する
3. 利用者がスレッドの一覧で Issue を見分けられるよう、題に `#<番号>` が無いスレッドの題を変更する。対象は、Issue の作業をしていて、状態が `done` でないスレッドにする
   - Issue の番号は、`read_thread` で読んだ最初の指示か、担当の PR のブランチの名前から読み取る
   - `rename_thread` に `thread_id` を指定し、題を `#<Issue の番号> <スレッドの作業の目的>` にする。例: `ログインの修正` は `#24 ログインの修正` にする
