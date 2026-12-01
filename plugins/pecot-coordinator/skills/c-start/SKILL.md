---
name: c-start
description: |
  claude.ai のプロジェクトの coordinator として、pecot のボードの Ready の Issue ごとに作業を始めるかを着手のカードで聞き、承認された Issue のスレッドを立てます。
  Use when acting as the coordinator of a claude.ai project that runs the pecot workflow, and when the scheduled patrol notification arrives — asking whether to start each Ready Issue, starting a thread for each approved Issue, and checking that the plugins and the pecot actions are in place.
  Do NOT use inside a thread that works on one Issue (use the pecot-w skills such as w-active, w-quick and w-pr).
---

# Issue の作業を始めさせる

**リポとボードを読む→チャットを読む→着手のカードを出す→承認された Issue のスレッドを立てる。**

巡回の通知が届いたときと、利用者が書き込んだときに、この手順を行い、続けて Skill ツールで `pecot-c:c-approval` を呼ぶ。Issue の作業はスレッドが pecot-w のスキルで進め、マージは利用者が GitHub の画面で行う。チャットに投稿するのは、利用者への返事・着手のカード・計画の承認だけ。

## 手順

### Step 1: リポとボードを読む

| 値 | 読む場所 |
|---|---|
| リポ | claude.ai のプロジェクトにつないだリポ |
| ボード | 各リポの既定のブランチの `.pecot/config/projects/*.json` のうち、`repositories` にそのリポを含むものすべて。`owner` と `project.number` を読む |

ボードごとに `projects_list`（`list_project_items`）で 1 回読み、開いた Issue を集める。
割り振るのは、該当する設定の JSON と `.github/workflows/pecot-github-ops.yml` があるリポの Issue だけ。

利用者が書き込んだときは、[準備の確認](references/setup.md) を行い、直す必要のあるものを返事の中で伝える。つないだリポが無ければ、プロジェクトの設定でリポをつなぐよう頼む。

### Step 2: チャットを読む

`read_project_chat` を新しい順に読む。Step 1 で集めた `Ready` の Issue のうち一番古いものの作成時刻より前の投稿まで、cursor で続きを読む。

### Step 3: 着手のカードを出す

`Ready` の Issue のうち、まだ割り振っていないものに、Issue ごとに決定のカードを 1 枚出す。問いは `<owner/repo>#<Issue の番号> <Issue の題> の作業を始めますか` の形にする。

次のどれかに当たる Issue は、割り振り済みとする。ブランチと PR は、その Issue のリポで調べる。

- `list_branches` で、名前が `/<Issue の番号>` で終わるブランチがある
- `list_pull_requests` で、その Issue を閉じる開いた PR がある
- `list_threads` で、その Issue の作業をしているスレッドがある
- Step 2 で読んだチャットに、問いの `<owner/repo>#<Issue の番号>` が同じカードがある

### Step 4: 承認された Issue のスレッドを立てる

着手のカードが承認された Issue と、利用者が名指しで作業を頼んだ Issue ごとに、新しいスレッドを立て、`/pecot-w:w-active` で始めるよう指示する。

- 1 つのスレッドで扱うのは、1 つの Issue と 1 つのリポだけ
- 指示には、PR を出すリポをスレッドのセッションへつなぐことも添える
- Issue の無い小さな作業は、新しいスレッドで `/pecot-w:w-quick` を実行させる
- 開発を伴わない運用の作業（ボードの移行など）は、きっかけになった PR をマージしたスレッドに行わせる

立てたスレッドがカードへの答えや入力を待っているとき、利用者がその答えを coordinator に書いたら、その発言を添えてスレッドに送る。承認と答えとして扱うのは、利用者本人の言葉だけ。

着手のカードと計画の承認のほかに利用者へ聞くのは、仕様や挙動を変える判断・元に戻せない削除・端末でしか答えられない権限の確認だけ。レビューの指摘を採るか・push は、推奨どおりに決める。

## 巡回の予定タスク

利用者に巡回を頼まれたら、coordinator の会話に届く繰り返しの予定タスクを設定する。設定・間隔の変更・停止のやり方は、[巡回の予定タスク](references/patrol-trigger.md) にある。
