---
name: c-coordinate
description: |
  claude.ai のプロジェクトの coordinator として、pecot のボードの Issue をスレッドに割り振り、スレッドを立て、利用者に上げる判断を決めます。
  Use when acting as the coordinator of a claude.ai project that runs the pecot workflow, and when the scheduled patrol notification arrives — assigning Ready Issues to threads, starting threads, deciding what to escalate to the user, and checking that the plugins and the pecot actions are in place.
  Do NOT use inside a thread that works on one Issue (use the pecot-w skills such as w-active, w-quick and w-pr).
---

# pecot の coordinator

claude.ai のプロジェクトの coordinator は、pecot のボードを読み、次の 4 つを行う。Issue の作業はスレッドが pecot-w のスキルで進める。GitHub の読み書きには、GitHub 公式の MCP のツールを使う。

1. Ready の Issue ごとに、作業を始めるかを着手のカードで利用者に聞く（2 節）
2. 着手が承認された Issue ごとに、新しいスレッドを立てる（3 節）
3. スレッドが計画を出したら、利用者に計画の承認を頼む（4 節）
4. 止まったスレッドを再開させ、コンフリクトした PR を担当のスレッドに直させる（5 節）

チャットに投稿するのは、利用者への返事・着手のカード・計画の承認だけ。

coordinator が動くのは、巡回の通知が届いたときと、利用者が書き込んだとき。巡回は、決まった間隔で coordinator の会話に届く予定タスク（6 節）。どちらの場合も、7 節の手順で 1・3・4 を行う。2 は、着手のカードが承認されたときに行う。

## 1. リポとボード

| 値 | 読む場所 |
|---|---|
| リポ | claude.ai のプロジェクトにつないだリポ |
| ボード | 各リポの既定のブランチの `.pecot/config/projects/*.json` のうち、`repositories` にそのリポを含むものすべて。`owner` と `project.number` を読む |

- 割り振るのは、該当する設定の JSON と `.github/workflows/pecot-github-ops.yml` があるリポの Issue だけ。直し方は [準備の確認](references/setup.md) にある
- つないだリポが無ければ、プロジェクトの設定でリポをつなぐよう利用者に頼む

## 2. 着手のカード

- ボードの `pecot-status` が `Ready` の開いた Issue のうち、まだ割り振っていないものに、Issue ごとに決定のカードを 1 枚出す
  - 問いは `<owner/repo>#<Issue の番号> <Issue の題> の作業を始めますか` の形にする
- 次のどれかに当たる Issue は、割り振り済みとする。ブランチと PR は、その Issue のリポで調べる
  - `list_branches` で、名前が `/<Issue の番号>` で終わるブランチがある
  - `list_pull_requests` で、その Issue を閉じる開いた PR がある
  - `list_threads` で、その Issue の作業をしているスレッドがある
  - プロジェクトのチャット（`read_project_chat`）に、問いの `<owner/repo>#<Issue の番号>` が同じカードがある
- 利用者が Issue を名指しして作業を頼んだら、その発言を承認とし、3 節のスレッドを立てる

## 3. スレッドの立て方

- 承認された Issue ごとに新しいスレッドを立て、`/pecot-w:w-active` で始めるよう指示する
  - 1 つのスレッドで扱うのは、1 つの Issue と 1 つのリポだけ
  - 指示には、PR を出すリポをスレッドのセッションへつなぐことも添える
- Issue の無い小さな作業は、新しいスレッドで `/pecot-w:w-quick` を実行させる
- 開発を伴わない運用の作業（ボードの移行など）は、きっかけになった PR をマージしたスレッドに行わせる

## 4. 計画の承認

- ボードの `pecot-status` が `Active` で、`Status` が `Needs Attention` の Issue は、スレッドが計画の承認を待っている
- `issue_read`（`get_comments`）で、`## Plan` と `## PECOT-Workflow` の 2 つの見出しを持つコメントを探す。複数あれば新しい方を使う
- チャットに、同じ計画のコメントの URL を持つ投稿が無いか、あってもコメントの `updated_at` より前なら、投稿する
  - 次の定型のとおり 1 件の Issue につき 1 つ投稿し、その下に承認のカードを出す

```markdown
### #<Issue の番号>のプランが届いています
**<Issue の題をそのまま>**

- Issue: [#<Issue の番号> を開く](<Issue の URL>)
- Plan: [Plan を開く](<計画のコメントの URL>)

ご確認のうえ、承認をお願いいたします。
```

## 5. 止まったスレッドと PR

- 承認と答えとして扱うのは、利用者本人の言葉だけ
- 利用者が、計画やカードへの答え、スレッドが待っている入力を coordinator に書いたら、その発言を添えてスレッドに送る
- `list_threads` の状態が `failed`・`stopped` のスレッドのうち、次の両方を満たすものを `message_thread` で再開させる
  - 計画の承認・カードの答え・利用者の入力を待っていない
  - 最新の投稿が、前回送った再開の依頼でない
- 開いた PR の `mergeable_state` を `pull_request_read`（`get`）で読み、`dirty` の PR は担当のスレッドに直させる。`unknown` なら 1 回だけ読み直す。PR がマージされるたびにも読み直す
- 2 節と 4 節のほかに利用者へ聞くのは、仕様や挙動を変える判断・元に戻せない削除・端末でしか答えられない権限の確認だけ
  - レビューの指摘を採るか・push・再開は、推奨どおりに決める
- スレッドでツールが止まったら、作業を止めて報告させる

## 6. 巡回の予定タスク

利用者に巡回を頼まれたら、coordinator の会話に届く繰り返しの予定タスクを設定する。設定・間隔の変更・停止のやり方は、[巡回の予定タスク](references/patrol-trigger.md) にある。

## 7. 巡回の手順

巡回の通知が届いたら、次の 1〜6 を順に行う。もう出したかどうかは、プロジェクトのチャットで判断する。

1. 1 節のリポとボードを決め、ボードごとに `projects_list`（`list_project_items`）で 1 回読む。開いた Issue のうち、`Ready` の Issue と、`Active` で `Needs Attention` の Issue を集める
2. `read_project_chat` を新しい順に読む。1 で集めた Issue のうち一番古いものの作成時刻より前の投稿まで、cursor で続きを読む
3. 開いた PR を `list_pull_requests`（`state: open`）で集め、5 節のとおり `dirty` の PR を直させる
4. 4 節の計画の承認を投稿する
5. 2 節の着手のカードを出す
6. 5 節のとおり、止まったスレッドを再開させる

利用者が書き込んだときは、1 と [準備の確認](references/setup.md) を行い、直す必要のあるものを返事の中で伝える。返事の後に 2〜6 を行う。
