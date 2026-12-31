---
name: c-start
description: |
  claude.ai のプロジェクトの coordinator として、pecot のボードの Issue の作業をスレッドに始めさせます。計画の承認を頼み、Ready の Issue ごとに着手のカードで聞き、承認された Issue のスレッドを立てます。Issue の起票と、利用者が名指しした Epic の分解のスレッドも立てます。Issue の無い作業の依頼は起票するスレッドに割り振り、スレッドの報告と質問にも対応します。
  Use when acting as the coordinator of a claude.ai project that runs the pecot workflow, each time the user writes in the project, including a request for work that has no Issue however small it is, and each time a thread reports, asks a question or waits for an answer — asking the user to approve plans, asking whether to start each Ready Issue, starting a thread for each approved Issue and a thread that files an Issue or breaks down an Epic the user names, showing a waiting thread's decision card, answering a thread about its review findings, and checking that the plugins and the pecot actions are in place.
  Do NOT use inside a thread that works on one Issue (use the pecot-w skills such as w-active, w-ready, w-breakdown and w-pr) or for a report that a pull request was merged (use c-patrol).
when_to_use: "Ready の Issue の作業を始めたい、届いた計画を承認したい、ボードの Issue をスレッドに割り振りたい、Issue の起票・Epic の分解をスレッドに始めさせたい、Issue の無い作業を頼みたい、スレッドが報告・質問・答え待ちを伝えてきた"
---

# Issue の作業を始めさせる

**リポジトリとボードを読む→チャットを読む→計画の承認を頼む→着手のカードを出す→承認された Issue のスレッドを立てる。**

このスキルを使うターンでは毎回、Step 1 から手順を行い、そのターンに読んだボード・チャット・ブランチ・PR・スレッドをもとに判断する。利用者の書き込み、スレッドからの依頼・報告・質問、Skill ツールでの再度の呼び出しのターンも含む。

## 手順

前のターンの後に、スレッドはブランチや PR を作成し、利用者はカードに答えるので、前のターンに読んだボードやスレッドの状態では割り振り済みを判定できない。

Issue の作業はスレッドが pecot-w のスキルで進め、マージは利用者が GitHub の画面で行う。チャットには利用者への返事・着手のカード・計画の承認・マージの後に利用者が行う作業の案内を投稿する。

もう出したかどうかは Step 2 で読むプロジェクトのチャットで判断する。

### Step 1: リポジトリとボードを読む

| 値 | 場所 |
|---|---|
| リポジトリ | claude.ai のプロジェクトにつないだリポ |
| ボード | 各リポの既定のブランチの `.pecot/config/projects/*.json` のうち、`repositories` にそのリポを含むものすべて。`owner` と `project.number` を読む |
| 集約リポジトリ | Epic が載っているボードの設定の JSON の `aggregation_repo`。Epic が載っているボードは `list_project_items` の結果で判定する。Step 5 の Epic の分解で使う |

ボードごとに `projects_list`（`list_project_items`）で 1 回読む。開いた Issue のうち、`Ready` の Issue と、`Active` で `Needs Attention` の Issue を集める。
割り振る Issue は、`repositories` にリポを含む設定の JSON と `.github/workflows/pecot-github-ops.yml` があるリポの Issue に絞る。

利用者がチャットに書き込んだときは、[準備の確認](references/setup.md) を行い、不備のあるものを返事の中で伝える。つないだリポが無ければ、プロジェクトの設定でリポをつなぐよう頼む。

### Step 2: チャットを読む

`read_project_chat` を新しい順に読む。Step 1 で集めた Issue のうち一番古いものの作成時刻より前の投稿まで、cursor で続きを読む。

### Step 3: 計画の承認を頼む

`Active` で `Needs Attention` の Issue は、スレッドが計画の承認を待っている。スレッドは、計画の説明と計画のコメントへのリンクを返信に書き、続けて計画の承認の決定のカードを出している。

`list_threads` を `state: blocked` で呼び、`next_cursor` が無くなるまで読む。
各スレッドを `read_thread` で読み、`tool` が `ask_decision` の記録からカードを探す。
探すのは、問いが、承認を待つ Issue の題から `[Task]` などの種別の接頭辞を外した文と一致するカードにする。
`tool` が `decide` の記録は、カードへの選択か取り下げを表す。`decision_id` がそのカードの id の記録が後に無いカードを集める。

チャットに同じ Issue の「プランが届いています」の投稿が無いか、あってもカードの作成時刻より前なら、投稿する。投稿は 1 件の Issue ごとに次の 1 行だけとし、その行の下で、そのカードを `decision_ids` で出す。

```markdown
### プランが届いています [#⁠<Issue の番号>](<計画のコメントの URL>)
```

計画のコメントの URL は、カードの前のスレッドの返信から取得する。
リンクの文字は `#` と番号の間に U+2060（word joiner）を入れた `#⁠<Issue の番号>` にする。

### Step 4: 着手のカードを出す

`Ready` の Issue のうち、まだ割り振っていないものに、Issue ごとに決定のカードを 1 枚出す。問いは `<owner/repo>#<Issue の番号> <Issue の題> の作業を始めますか` の形にする。

カードを出す前に、そのターンに Issue のリポごとに `list_branches` と `list_pull_requests`（`state: open`）を読む。プロジェクトの `list_threads` も読む。次のどれかに当たる Issue は割り振り済みとする。

- `list_branches` で、名前が `/<Issue の番号>` で終わるブランチがある
- `list_pull_requests` で、その Issue を閉じる開いた PR がある
- `list_threads` で、その Issue の作業をしているスレッドがある
  - 題が `#<Issue の番号>` で始まるスレッドは、`read_thread` で読んで確かめる。`/pecot-w:w-ready` か `/pecot-w:w-backlog` で起票だけを行い、作業を終了したスレッドは除外する
- Step 2 で読んだチャットに、問いの `<owner/repo>#<Issue の番号>` が同じカードがある

### Step 5: 承認された Issue のスレッドを立てる

着手のカードが承認された Issue と、利用者が名指しで作業を頼んだ Issue ごとに、新しいスレッドを立て、`/pecot-w:w-active` で作業を始めるよう指示する。
着手のカードが承認された Issue は、そのターンに Step 1 で読んだボードで `Ready` のままのときだけ、スレッドを立てる。カードを出してから答えが届くまでの間に、Issue が閉じられたり、前提ができて `Blocked` に移ったりしていることがある。

同じ Issue のブランチと PR が 2 つ作成されるのを防ぐため、スレッドを立てる前に、Step 4 と同じ方法で、その Issue の作業をしているスレッドを探す。
見つけたスレッドの状態が `done` でなければ、新しいスレッドを立てる代わりに、利用者の発言をそのスレッドに送る。

- 1 つのスレッドには 1 つの Issue と 1 つのリポを割り振る
- 利用者がスレッドの一覧で作業を見分けられるよう、`issue_read`（`get`）で Issue の題を読んでから、スレッドの題を `#<Issue の番号> <作業の目的を表す文>` の形にする。例: `#<Issue の番号> README の誤字を直す`
- 指示には PR を出すリポをスレッドのセッションへつなぐことも添える
- 利用者が Issue の無い作業か Issue の起票を頼んだら、作業の大小に関係なく、新しいスレッドで `/pecot-w:w-ready` を実行させる。Epic の起票なら `/pecot-w:w-backlog` を実行させる
  - 指示に記載するのは、利用者の発言の引用と実行するスキルと、スレッドのセッションへつなぐリポだけにする。依頼に無い範囲が Issue に入るのを防ぐために、こうする。範囲は、起票するスレッドが利用者に確かめる
  - w-backlog のときにつなぐリポは `aggregation_repo` のリポにする。`aggregation_repo` が null なら、利用者が挙げたリポにする
  - w-ready のときにつなぐリポは、実装するリポと、`aggregation_repo` のリポにする。実装するリポは、利用者が挙げたリポか、依頼の作業の対象のリポにする
- 利用者が名指しした Issue が Epic なら、`/pecot-w:w-active` の代わりに [Epic の分解のスレッド](references/epic-breakdown.md) のとおりにスレッドを立てる。`issue_read`（`get`）で読んだ題が `[Epic]` で始まるか、`issue_type` が `Epic` の Issue を Epic とする
- 開発を伴わない運用の作業（ボードの移行など）は、きっかけになった PR をマージしたスレッドに行わせる

利用者が coordinator に宛てて書いた質問や意見には、coordinator がチャットで答える。

スレッドの返信や利用者の書き込みで PR のマージを知ったら、Skill ツールで `pecot-c:c-patrol` を呼び、次の巡回を待たずに c-patrol の手順を行う。

マージの判断は、利用者が GitHub の PR の画面で行う。スレッドが CI の成功や、PR の準備の完了を報告したら、報告を読むだけでターンを終え、利用者のマージを待つ。

計画の承認のほかに、スレッドが決定のカードで答えを待つことがある。そのカードをチャットに `decision_ids` で出すときは、利用者がスレッドを読まずに選べるよう、何の作業の判断かと各案を選んだときに起きることをカードの上に書く。

着手のカード・計画の承認のほかに利用者へ聞くことは、仕様や挙動を変える判断・元に戻せない削除・端末でしか答えられない権限の確認に絞る。レビューの指摘の採否と push は推奨どおりに決める。
