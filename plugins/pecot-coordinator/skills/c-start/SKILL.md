---
name: c-start
description: |
  claude.ai のプロジェクトの coordinator として、pecot のボードの Issue の作業をスレッドに始めさせます。シナリオの合意と計画の承認を頼み、Ready の Issue ごとに着手のカードで聞き、承認された Issue のスレッドを立てます。Epic の起票と、利用者が名指しした Epic の分解のスレッドも立てます。
  Use when acting as the coordinator of a claude.ai project that runs the pecot workflow, each time the user writes in the project or a thread asks for it — asking the user to agree on scenarios and approve plans, asking whether to start each Ready Issue, starting a thread for each approved Issue and a thread that files an Epic or breaks down one the user names, and checking that the plugins and the pecot actions are in place.
  Do NOT use inside a thread that works on one Issue (use the pecot-w skills such as w-active, w-quick, w-breakdown and w-pr).
when_to_use: "Ready の Issue の作業を始めたい、届いた計画を承認したい、ボードの Issue をスレッドに割り振りたい、Epic の起票・分解をスレッドに始めさせたい"
---

# Issue の作業を始めさせる

**リポジトリとボードを読む→チャットを読む→シナリオの合意を頼む→計画の承認を頼む→着手のカードを出す→承認された Issue のスレッドを立てる。**

このスキルを使うターンでは毎回、Step 1 から手順を行い、そのターンに読んだボード・チャット・ブランチ・PR・スレッドをもとに判断する。利用者の書き込み、スレッドからの依頼、Skill ツールでの再度の呼び出しのターンも含む。前のターンの後に、スレッドはブランチや PR を作成し、利用者はカードに答えるので、前のターンに読んだボードやスレッドの状態では割り振り済みを判定できない。

Issue の作業はスレッドが pecot-w のスキルで進め、マージは利用者が GitHub の画面で行う。チャットには利用者への返事・着手のカード・シナリオの合意・計画の承認・マージの後に利用者が行う作業の案内を投稿する。

## 手順

もう出したかどうかは Step 2 で読むプロジェクトのチャットで判断する。

### Step 1: リポジトリとボードを読む

| 値 | 場所 |
|---|---|
| リポジトリ | claude.ai のプロジェクトにつないだリポ |
| ボード | 各リポの既定のブランチの `.pecot/config/projects/*.json` のうち、`repositories` にそのリポを含むものすべて。`owner` と `project.number` を読む |
| 集約リポジトリ | Epic が載っているボードの設定の JSON の `aggregation_repo`。Epic が載っているボードは `list_project_items` の結果で判定する。Step 6 の Epic の分解で使う |

ボードごとに `projects_list`（`list_project_items`）で 1 回読む。開いた Issue のうち、`Ready` の Issue と、`Active` で `Needs Attention` の Issue を集める。
割り振る Issue は、`repositories` にリポを含む設定の JSON と `.github/workflows/pecot-github-ops.yml` があるリポの Issue に絞る。

利用者がチャットに書き込んだときは、[準備の確認](references/setup.md) を行い、不備のあるものを返事の中で伝える。つないだリポが無ければ、プロジェクトの設定でリポをつなぐよう頼む。

### Step 2: チャットを読む

`read_project_chat` を新しい順に読む。Step 1 で集めた Issue のうち一番古いものの作成時刻より前の投稿まで、cursor で続きを読む。

### Step 3: シナリオの合意を頼む

w-active と w-quick のスレッドは、計画を書く前の発見の Step でシナリオの案を返信に書く。続けてシナリオの合意の決定のカードを出し、利用者の答えを待つ。

`list_threads` を `state: blocked` で呼び、`next_cursor` が無くなるまで読む。
各スレッドを `read_thread` で読み、`tool` が `ask_decision` の記録のうち、問いが `#<Issue の番号> をこのシナリオの案で計画してよいですか` と一致するカードを探す。
`tool` が `decide` の記録は、カードへの選択か取り下げを表す。`decision_id` がそのカードの id である記録が後に無いカードを集める。

合意のカードとして扱うのは、問いが定型と一致するカードだけにする。計画の承認のカードの問いは Issue の題なので、Step 4 で扱う。

Step 1 で集める Issue には発見の Step のスレッドの Issue が入らないため、Step 2 の読む範囲がカードに届かないことがある。Step 2 で読んだチャットが、集めたカードのうち一番古いものの作成時刻に届いていなければ、cursor で続きを読む。

チャットに同じスレッドへのリンクを持つ「シナリオが届いています」の投稿が無いか、あってもカードの作成時刻より前なら、投稿する。1 枚のカードにつき次の 1 行だけを投稿し、その下に、そのカードを `decision_ids` で出す。

```markdown
### シナリオが届いています [#⁠<Issue の番号>](#<スレッドの id>)
```

`<スレッドの id>` には `read_thread` の結果の `thread_id` を書く。リンクの文字は Step 4 と同じく、`#` と番号の間に U+2060（word joiner）を入れる。

### Step 4: 計画の承認を頼む

`Active` で `Needs Attention` の Issue は、スレッドが計画の承認を待っている。`issue_read`（`get_comments`）で、`## Story` と `## Rules` の 2 つの見出しを持つコメントを探す。複数あれば新しい方を使う。

チャットに同じ計画のコメントの URL を持つ投稿が無いか、あってもコメントの `updated_at` より前なら、投稿する。1 件の Issue につき次の 1 行だけを投稿し、その下に、スレッドが出した計画の承認のカードを `decision_ids` で出す。

```markdown
### プランが届いています [#⁠<Issue の番号>](<計画のコメントの URL>)
```

リンクの文字は `#` と番号の間に U+2060（word joiner）を入れた `#⁠<Issue の番号>` にする。

### Step 5: 着手のカードを出す

`Ready` の Issue のうち、まだ割り振っていないものに、Issue ごとに決定のカードを 1 枚出す。問いは `<owner/repo>#<Issue の番号> <Issue の題> の作業を始めますか` の形にする。

カードを出す前に、そのターンに Issue のリポごとに `list_branches` と `list_pull_requests`（`state: open`）を読む。プロジェクトの `list_threads` も読む。次のどれかに当たる Issue は割り振り済みとする。

- `list_branches` で、名前が `/<Issue の番号>` で終わるブランチがある
- `list_pull_requests` で、その Issue を閉じる開いた PR がある
- `list_threads` で、その Issue の作業をしているスレッドがある
- Step 2 で読んだチャットに、問いの `<owner/repo>#<Issue の番号>` が同じカードがある

### Step 6: 承認された Issue のスレッドを立てる

着手のカードが承認された Issue と、利用者が名指しで作業を頼んだ Issue ごとに、新しいスレッドを立て、`/pecot-w:w-active` で作業を始めるよう指示する。
着手のカードが承認された Issue は、そのターンに Step 1 で読んだボードで `Ready` のままのときだけ、スレッドを立てる。カードを出してから答えが届くまでの間に、Issue が閉じられたり、前提ができて `Blocked` に移ったりしていることがある。

- 1 つのスレッドには 1 つの Issue と 1 つのリポを割り振る
- 利用者がスレッドの一覧で作業を見分けられるよう、`issue_read`（`get`）で Issue の題を読んでから、スレッドの題を `#<Issue の番号> <作業の目的を表す文>` の形にする。例: `#<Issue の番号> README の誤字を直す`
- 指示には PR を出すリポをスレッドのセッションへつなぐことも添える
- Issue の無い小さな作業は新しいスレッドで `/pecot-w:w-quick` を実行させる
- 利用者が Epic の起票を頼んだら、新しいスレッドで `/pecot-w:w-backlog` を実行させる。依頼に無い範囲が Epic に入らないよう、指示に記載するのは、利用者の発言の引用と `/pecot-w:w-backlog` と、スレッドのセッションへつなぐリポだけにする。範囲は、w-backlog のスレッドが利用者に確かめる
  - つなぐリポは `aggregation_repo` のリポにする。`aggregation_repo` が null なら、利用者が挙げたリポにする
- 利用者が名指しした Issue が Epic なら、`/pecot-w:w-active` の代わりに「Epic の分解」の節のとおりにスレッドを立てる。`issue_read`（`get`）で読んだ題が `[Epic]` で始まるか、`issue_type` が `Epic` の Issue を Epic とする
- 開発を伴わない運用の作業（ボードの移行など）は、きっかけになった PR をマージしたスレッドに行わせる

立てたスレッドが計画やカードへの答え、入力を待っているとき、利用者がその答えを coordinator に書いたら、その発言を添えてスレッドに送る。承認と答えには、利用者本人の言葉を使う。
利用者が coordinator に宛てて書いた質問や意見には、coordinator がチャットで答える。スレッドに送る発言は、スレッドが待っている答えと入力に限る。

スレッドの返信や利用者の書き込みで PR のマージを知ったら、Skill ツールで `pecot-c:c-patrol` を呼び、次の巡回を待たずに c-patrol の手順を行う。

シナリオの合意・計画の承認のほかに、スレッドが決定のカードで答えを待つことがある。そのカードをチャットに `decision_ids` で出すときは、利用者がスレッドを読まずに選べるよう、何の作業の判断かと各案を選んだときに起きることをカードの上に書く。

着手のカード・シナリオの合意・計画の承認のほかに利用者へ聞くことは、仕様や挙動を変える判断・元に戻せない削除・端末でしか答えられない権限の確認に絞る。レビューの指摘の採否と push は推奨どおりに決める。

#### Epic の分解

利用者が名指しした Epic ごとに、新しいスレッドを立て、次の順に作業するよう指示する。スレッドの題には Epic の `<owner/repo>#<番号>` を含める。

1. `/pecot-w:w-breakdown` で Epic を分解する
2. w-breakdown の案内に利用者が PR を作成すると答えたら、`/pecot-w:w-pr` で分解の PR を作成する
3. 分解の PR のマージの後に、同じスレッドで `/pecot-w:w-issueize` を実行し、各フェーズを Issue としてボードに登録する

w-breakdown が集約リポジトリで分解の成果物を作成できるよう、スレッドのセッションへつなぐリポは `aggregation_repo` のリポにする。`aggregation_repo` が null なら Epic のリポにする。

同じ Epic の分解のスレッドが重ならないよう、スレッドを立てる前に、分解のスレッドを探す。`list_threads` で状態が `done` でないスレッドのうち、題に Epic の `<owner/repo>#<番号>` を含むものを `read_thread` で読む。最初の指示に `/pecot-w:w-breakdown` とその Epic があるスレッドには、新しいスレッドを立てずに、利用者の発言を添えて送る。
