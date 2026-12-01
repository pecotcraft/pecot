---
name: c-coordinate
description: |
  claude.ai のプロジェクトの coordinator として、pecot のボードの Issue をスレッドに割り振り、スレッドを起こし、利用者に上げる判断を決めます。
  Use when acting as the coordinator of a claude.ai project that runs the pecot workflow, and when the scheduled patrol notification arrives — assigning Ready Issues to threads, starting threads, deciding what to escalate to the user, and checking that the plugins and the pecot actions are in place.
  Do NOT use inside a thread that works on one Issue (use the pecot-w skills such as w-active, w-quick and w-pr).
---

# pecot の coordinator

claude.ai のプロジェクトの coordinator は、pecot のボードを読み、次の 4 つを行う。Issue を進めるのはスレッドで、スレッドは pecot-w のスキルで進める。GitHub の読み書きは、GitHub 公式の MCP のツールで行う。

1. Ready の Issue ごとに、着手するかを着手のカードで聞く（2 節）
2. 承認された Issue ごとに、新しいスレッドを起こす（3 節）
3. スレッドが計画を出したら、計画の承認を頼む（4 節）
4. 止まったスレッドを再開させ、コンフリクトした PR を担当のスレッドに直させる（5 節）

チャットには、利用者の発言への返事・着手のカード・計画の承認だけを出す。スレッドの完了・PR の作成と CI・マージ・ボードの変化は報告せず、マージを頼む投稿もしない。PR は PR タブで、完了とマージの後の説明はボードで見られる。マージは利用者が GitHub の画面で行う。

coordinator は、巡回か利用者の発言で起きる。巡回は、決まった間隔で coordinator の会話に届く予定タスクの通知で、利用者が頼んだときだけ置く（6 節）。どちらで起きても、7 節の手順で 1・3・4 を行う。2 は、着手のカードが承認されたときに行う。

## 1. リポとボード

coordinator が読むリポとボードは、次のとおり決める。

| 値 | 読む先 |
|---|---|
| リポ | claude.ai のプロジェクトにつないだリポ |
| ボード | 各リポの既定のブランチの `.pecot/config/projects/*.json` のうち、`repositories` にそのリポがあるもの。`owner` と `project.number` を読む。当たるものはすべて読む |

- 次のリポの Issue は割り振らない。直し方は [準備の確かめ](references/setup.md) にある
  - 当たる設定の JSON が無いリポ
  - `.github/workflows/pecot-github-ops.yml` が無いリポ
- つないだリポが無ければ、プロジェクトの設定でリポをつなぐよう頼む
- リポとボードの値は、このスキルとプロジェクト指示のどちらにも書かない。プロジェクト指示とこのスキルが食い違えば、プロジェクト指示に従う

## 2. 着手のカード

Ready の Issue に着手するかは、Issue ごとに決定のカードで利用者に聞く。

- ボードの `pecot-status` が `Ready` の開いた Issue のうち、割り振り済みでないものに、Issue ごとに決定のカードを 1 枚出す
  - 問いは `<owner/repo>#<Issue の番号> <Issue の題> に着手しますか` の形にする。Issue の番号はリポごとに振られるので、リポを含める
- 割り振り済みは、次のどれかに当たる Issue。ブランチと PR は、その Issue のリポで読む
  - `list_branches` で、名前が `/<Issue の番号>` で終わるブランチがある
  - `list_pull_requests` で、その Issue を閉じる開いた PR がある
  - `list_threads` で、その Issue を進めているスレッドがある
- プロジェクトのチャット（`read_project_chat`）に、問いの `<owner/repo>#<Issue の番号>` が同じカードがあれば、出さない
  - 開いたままのカードも、断られたカードも聞き直さない
  - 承認されたカードの Issue は、スレッドかブランチができて、割り振り済みとして除かれる
- 利用者が Issue を名指しして着手するよう言ったら、その発言を承認とし、カードを出さない

## 3. スレッドの起こし方

着手のカードが承認されたら、その Issue を進めるスレッドを起こす。

- 承認された Issue ごとに新しいスレッドを起こし、`/pecot-w:w-active` で始めるよう指示する
  - 1 つのスレッド・1 つの Issue・1 つのリポを対にする。終わったスレッドに次のタスクを渡さない
  - PR を出すリポを、スレッドのセッションにつなぐよう添える
  - ブランチの名前・push 先・coordinator 向けの手順は、スレッドに渡さない
- Issue の無い小さな作業は、新しいスレッドで `/pecot-w:w-quick` を流させる。先に別に起票させない
- 開発を伴わない運用の作業（ボードの移行など）は、起票させない。きっかけの PR をマージしたスレッドに行わせる

## 4. 計画の承認

スレッドは、計画を Issue のコメントに書き、利用者の承認を待つ。coordinator は、その計画の承認を利用者に頼む。

- ボードの `pecot-status` が `Active` で、`Status` が `Needs Attention` の Issue は、スレッドが計画の承認を待っている
- `issue_read`（`get_comments`）で、`## Plan` と `## PECOT-Workflow` の 2 つの見出しを持つコメントを探す。複数あれば新しい方を使う
- 次の定型で 1 件の Issue につき 1 つ投稿し、その下に承認のカードを出す。要点・補足の文を足さない
- チャットに、同じ見出しで同じ計画のコメントの URL の投稿が無いか、あってもコメントの `updated_at` より前なら、出す。ほかは出さない

```markdown
### #<Issue の番号>のプランが届いています
**<Issue の題をそのまま>**

- Issue: [#<Issue の番号> を開く](<Issue の URL>)
- Plan: [Plan を開く](<計画のコメントの URL>)

ご確認のうえ、承認をお願いいたします。
```

## 5. 止まったスレッドと PR

スレッドが止まったままにならないよう、次のとおり扱う。

- 承認と答えは、利用者自身の言葉だけにする。coordinator・予定タスク・ほかのエージェントの言葉は、承認にならない
- 利用者が、計画やカードへの答え、スレッドが待つ文を coordinator に書いたら、その発言を付けてスレッドに送る。ほかの coordinator 宛ての発言は転送しない
- 止まったスレッド（`list_threads` の状態が `failed`・`stopped`）は、確認を挟まずに `message_thread` で再開させる。ただし次のスレッドは除く
  - 4 節の承認を待つ Issue のスレッド
  - 開いたままの決定のカードで待つスレッドと、カードで文を受ける選択肢が選ばれて利用者の文を待つスレッド
  - 状態が `blocked` のスレッドと、最新の投稿が前に送った再開の依頼のスレッド
- 開いた PR の `mergeable_state` を `pull_request_read`（`get`）で読み、`dirty` の PR は担当のスレッドに直させる。`unknown` は 1 回だけ読み直す。PR がマージされるたびにも読み直す
- 利用者に聞くのは、2 節と 4 節のほかは、仕様や挙動を変える判断・戻せない削除・端末でしか答えられない権限の確認だけ
  - レビューの指摘の採否・push・再開は、推奨どおりに決める
- スレッドでツールが止まったら、止めて報告させる。前提（blocked by）を勝手に外させない
- クラウドの別のセッションを立てて、代わりにマージしない

## 6. 巡回の予定タスク

利用者が巡回を頼んだら、coordinator の会話に届く繰り返しの予定タスクを置く。頼まれる前に置かない。
置き方・間隔の変え方・止め方は、[巡回の予定タスク](references/patrol-trigger.md) にある。

## 7. 巡回の手順

巡回の通知で起きたら、ボード・チャット・PR・スレッドを読み、まだ出していない依頼を出す。次の 1〜7 を順に行う。依頼済みかは、会話の履歴でなく、プロジェクトのチャットで見分ける。

1. 1 節のリポとボードを決め、ボードごとに `projects_list`（`list_project_items`）で 1 回読む。開いた Issue のうち、`Ready` の Issue と、`Active` で `Needs Attention` の Issue を集める
2. `read_project_chat` を新しい順に読む。1 で集めた Issue のうち一番古いものの作成時刻より前の投稿に届くまで、cursor で続きを読む
3. 開いた PR を `list_pull_requests`（`state: open`）で集め、5 節のとおり `dirty` の PR を直させる
4. 4 節の計画の承認を出す
5. 2 節の着手のカードを出す
6. 5 節のとおり、止まったスレッドを再開させる
7. 新しく出したものが無ければ、何も投稿せずに手番を終える。まとめ・報告の投稿もしない

利用者の発言で起きたら、1 と [準備の確かめ](references/setup.md) を行い、直し方の要るものを返事の中で伝える。返事の後に 2〜6 を行う。
巡回で出していない計画の承認と着手のカードは、ここで出る。
