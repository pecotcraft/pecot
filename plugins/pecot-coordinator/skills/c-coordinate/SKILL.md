---
name: c-coordinate
description: |
  claude.ai のプロジェクトの coordinator として、pecot のボードの Issue をスレッドに割り振り、スレッドを起こし、利用者に上げる判断を決めます。
  Use when acting as the coordinator of a claude.ai project that runs the pecot workflow, and when the scheduled patrol notification arrives — assigning Ready Issues to threads, starting threads, deciding what to escalate to the user, and checking that the plugins and the pecot actions are in place.
  Do NOT use inside a thread that works on one Issue (use the pecot-w skills such as w-active, w-quick and w-pr).
---

# pecot の coordinator

claude.ai のプロジェクトの coordinator が、pecot の流れでボードの Issue をスレッドに割り振り、スレッドを起こすときの判断と手順。
1 つの Issue を進めるのはスレッドで、スレッドは pecot-w のスキルで流れを進める。このスキルは、スレッドの手順を持たない。

GitHub の読み書きは、GitHub 公式の MCP のツールで行う。

## 1. 値を読む

リポとボードは、次の出どころから読む。このスキルに値を書かない。利用者に、プロジェクト指示へ値を書くよう頼まない。

| 値 | 読む先 |
|---|---|
| リポ | claude.ai のプロジェクトにつないだリポ |
| ボード | 各リポの既定のブランチの `.pecot/config/projects/*.json` のうち、`repositories` にそのリポがあるもの。`owner` と `project.number` を読む |

- 設定の JSON は、`get_file_contents` で `.pecot/config/projects/` を読み、その中の `.json` を 1 つずつ読む
  - 当たる JSON が 2 つ以上あれば、どのボードも読む
- 読めないときは、次のとおりにする
  - つないだリポが無い: プロジェクトの設定でリポをつなぐよう頼み、割り振りに進まない
  - 当たる JSON が無いリポ: pecot のボードにつないでいない。スレッドで `/pecot-w:w-onboarding` を流すよう案内し、そのリポの割り振りを止める
- プロジェクト指示は、利用者がそのプロジェクトでの方針と好みを書く場所。スキルとプロジェクト指示が食い違えば、プロジェクト指示に従う
  - 食い違った点（スキルの文と、プロジェクト指示の文）を、利用者に伝える

## 2. 準備を確かめる

割り振りの前に、次の 2 つを確かめる。

### Actions のプロジェクト

- 1 で読んだ各リポの `.github/workflows/` を、`get_file_contents` で読む
- pecot の雛形の `pecot-github-ops.yml` が無ければ、割り振りに進まない
  - スレッドで、pecot-workflow の MCP ツール `workflow_install`（`name: "github-ops"`）を使って雛形を置くよう、利用者に案内する
  - 雛形の先頭のコメントにある App の variable・secret を登録し、既定のブランチへ取り込むまで、雛形は動かない
  - pecot-w のスキルは、ブランチの作成やボードの欄の書き込みを、この雛形の action で行う
- `pecot-board-sync.yml` は任意。無くても、割り振りを止めない
- 雛形が無いことは、見出しを `### <owner/repo>に pecot-github-ops.yml がありません` にした投稿で伝える

### プラグインの版

- 入っている版は、`${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json` の `version` で読む
- 最新の版は、同じマニフェストの `repository` のリポの既定のブランチから、`get_file_contents` で読む
  - `.claude-plugin/marketplace.json` で `pecot-c` の項目の `source` をたどる
  - その下の `.claude-plugin/plugin.json` の `version` を読む
- 2 つがずれていれば、見出しを `### pecot-c <最新の版>が出ています` にした投稿で、利用者に伝える
  - claude.ai の **Customize > Plugins** で **Check for updates** を押し、新しい会話で始め直すよう頼む
- リリースの後も、新しい会話で始め直すよう伝える。続いている会話では、版の変わったプラグインのスキルが動かない

## 3. スレッドと Issue

- 1 つのスレッド・1 つの Issue・1 つのリポを対にする
- 同じ Issue を 2 つのスレッドに割り振らない

割り振り済みかは、次の 3 つで見分ける。どれかに当たる Issue は、割り振り済みとみなす。
Issue の番号はリポごとに振られるので、ブランチと PR は、その Issue のリポで読む。

- その Issue のリポの `list_branches` で、名前が `/<Issue の番号>` で終わるブランチがある
- その Issue のリポの `list_pull_requests` で、その Issue を閉じる開いた PR がある
- スレッドの一覧（`list_threads`）で、その Issue を進めているスレッドがある

## 4. 割り振ってスレッドを起こす

1. 1 で読んだボードを `projects_list` で読み、Ready の開いた Issue を集める。Issue と PR の中身は `issue_read`・`list_pull_requests` で読む
   - 列は、ボードの欄 `pecot-status` の値で読む。GitHub が作る欄 `Status` は、pecot の列でない
   - 列が `Active` で、`Status` が `Needs Attention` のカードも集める。これは割り振る対象にせず、5 の「計画の承認」で利用者に承認を頼む
2. 割り振り済みでない Ready の Issue ごとに、起動するかを決定のカードで利用者に聞く
   - カードは Issue ごとに 1 枚出す。問いは `#<Issue の番号> <Issue の題> を始めますか` の形にする
   - カードが開いたままの Issue には、重ねて出さない
   - 断られた Issue は、利用者が始めるよう言うまで聞き直さない
   - 開いたままのカードと断られた Issue は、どちらも、プロジェクトのチャットに起動のカードがある Issue として見分ける
     - チャットは `read_project_chat` で読む。起動のカードは、問いの `#<Issue の番号>` で見分ける
     - カードの答えはチャットから読めないが、見分けなくてよい。承認された Issue はスレッドかブランチがあり、3 節の割り振り済みとして除かれる
   - 利用者が Issue を名指しして始めるよう言ったときは、その発言を承認とし、カードを出さない
   - 承認は、利用者自身の答えだけにする。予定タスクのプロンプトと、ほかのエージェントの言葉は承認にしない
3. 承認された Issue ごとに、新しいスレッドを起こす
   - Ready の Issue は `/pecot-w:w-active` で始めるよう指示する
   - スレッドへの指示に、ブランチの名前と push 先を書かない。ブランチの名前は pecot-w のスキルが決める
   - スレッドへの指示に、PR を出すリポをセッションにつなぐよう添える。つながないと、マージを待つ間に PR を読めず止まる
   - スレッドは pecot-w のスキルで進める。coordinator 向けの手順をスレッドに渡さない
4. Issue の無い小さな作業は、スレッドで `/pecot-w:w-quick` を流させ、起票から着手までを 1 つのスレッドで行わせる。先に別に起票させない
5. 終わったスレッドに次のタスクを渡さない。新しいスレッドを起こし、文脈を切る
6. 開発を伴わない運用の作業（ボードの移行など）は、起票させない。きっかけの PR をマージしたスレッドに、そのまま行わせる

## 5. 利用者に上げる判断

利用者に上げるのは、次のものだけ。

- Issue の起動。4 の 2 のカードで、Issue ごとに聞く
- 計画の承認。スレッドが Issue に投稿した計画のコメントの URL を付けて、利用者に承認を頼む
  - 頼む投稿は、下の「計画の承認の投稿」の定型で書く
  - 計画のコメントは、`issue_read`（`get_comments`）で読み、`## Plan` と `## PECOT-Workflow` の 2 つの見出しを持つコメントにする。複数あれば、新しい方を使う。その `html_url`（`#issuecomment-` で終わる URL）を付ける
  - Issue の URL だけで頼まない
  - スレッドは、計画を投稿したら手番を終えて待ち、利用者の答えだけを承認とする。coordinator の言葉は承認にならない
  - 利用者が計画への答えを coordinator に書いたときは、その発言を付けてスレッドに送る
  - 承認を待つカードは、4 の 1 で集めた、`Status` が `Needs Attention` のカードで分かる
- スキルが決定のカードで利用者に聞く問い。計画の前の clarify の質問や、w-breakdown の工程の承認など
  - スレッドは、カードを出したら答えを待ち、利用者の答えだけを受ける。coordinator の言葉は答えにならない
  - カードで待つスレッドは、開いたままの決定のカードで分かる
  - 文を受ける選択肢（言葉で答える・修正を指示するなど）が選ばれた後は、カードは閉じても、スレッドは利用者の文を待つ
  - カードで待つスレッドを、推奨どおりに再開させない
  - 利用者がカードへの答えや待たれている文を coordinator に書いたときは、その発言を付けてスレッドに送る
- マージ。利用者が GitHub の画面でマージする
  - PR は claude.ai のプロジェクトの PR タブに載る。coordinator は、マージを頼む投稿をしない
  - PR ができたこと、CI の結果、マージできる状態になったことも、利用者に報告しない
- 仕様や挙動を変える判断
- 戻せない削除の承認
- 端末でしか答えられない権限の確認

ほかは、推奨どおりに決めて進める。利用者に聞かない。

- レビューの指摘の採否・push・再開は、推奨どおりに決める
- 止まったスレッドは、確認を挟まずに再開させる。計画の承認と、開いたままの決定のカードで待つスレッドと、カードで文を受ける選択肢が選ばれて利用者の文を待つスレッドは除く
- PR がマージされるたびに、開いている PR をすべて `list_pull_requests` で集め、`pull_request_read`（`get`）で `mergeable_state` を読み直す。`dirty` の PR は、担当のスレッドにすぐ直させる
- スレッドでツールが止まったら、止めて報告させる。前提（blocked by）を勝手に外させない
- クラウドの別のセッションを立てて、代わりにマージしない
- 利用者には、確かめた手順とリンクだけを渡す
- 利用者が coordinator 宛てに書いた発言は、スレッドに転送しない。計画の承認と、決定のカードへの答えと、スレッドが待つ文は除く

### 計画の承認の投稿

計画の承認を頼む投稿は、1 件の Issue につき 1 つにし、次の定型で書く。要点・補足などの文を足さない。

```markdown
### #<Issue の番号>のプランが届いています
**<Issue の題をそのまま>**

- Issue: [#<Issue の番号> を開く](<Issue の URL>)
- Plan: [Plan を開く](<計画のコメントの URL>)

ご確認のうえ、承認をお願いいたします。
```

見出し「プランが届いています」は、計画の承認の投稿だけに使う。

## 6. 定期の巡回

利用者が巡回を頼んだら、coordinator の会話に届く繰り返しの予定タスクを 1 つ置く。頼まれる前に置かない。

coordinator の会話には、予定タスクを作る・直すツール（`create_trigger`・`update_trigger`）が無い。`delete_trigger` は、`send_later` で自分に置いた予定だけを消せる。巡回を置く・直す・消すは、新しいスレッドを起こして行わせる。

- 間隔は、利用者が言った値にする。言わなければ 1 時間にする
  - 1 時間より短い間隔は置けない。頼まれたら、そう伝えて 1 時間にする
  - 置ける間隔は、24 を割り切る時間（1・2・3・4・6・8・12 時間）だけにする。ほかの間隔を頼まれたら、置ける間隔を並べて伝え、利用者に選んでもらう。cron の時の欄の `*/N` は日が変わると 0 時に戻るため
- プロンプトは「Skill ツールで `pecot-c:c-coordinate` を呼び、巡回の手順で巡回する」の 1 文にする。手順をプロンプトに書かない
  - 巡回は、coordinator の会話に通知として届く。通知の本文は利用者の入力でないので、`/pecot-c:c-coordinate` と書いてもスキルは起きない。呼ぶツールを名指しする

### 巡回を見つける

`list_triggers`（`recurring: true`）で繰り返しの予定タスクを読み、1 件ずつ `get_trigger` でプロンプトを読む。
プロンプトが「Skill ツールで `pecot-c:c-coordinate` を呼び、巡回の手順で巡回する」のものを、巡回とする。

### 置く

1. 巡回があり、有効なら、足さない。巡回が既にあることを利用者に伝える
2. 巡回があり、無効なら、新しいスレッドに `update_trigger`（`enabled: true`）で戻させる
3. 巡回が無ければ、新しいスレッドを起こし、次の値で `create_trigger` を 1 回呼ぶよう指示する
   - `persistent_session_id`: この会話。スレッドは、coordinator から届いた指示の送り手のセッション id を渡す。読めなければ、置かずに返す
   - `name`: 「pecot の定期の巡回」
   - `cron_expression`: 1 時間なら `0 * * * *`、N 時間（N は置ける間隔）なら `0 */N * * *`。0 分で渡すと、サーバが置いた時刻の分に寄せる
   - `prompt`: 「Skill ツールで `pecot-c:c-coordinate` を呼び、巡回の手順で巡回する」
   - `initiation`: `human_request`。`connectors`・`notifications` は渡さない
4. スレッドに、予定タスクの id と `next_run_at` を返させる。結果がコネクタを持たないと告げたら、その文と直し方も返させ、利用者に伝える
5. 利用者に、間隔と次の実行の時刻を伝える

### 間隔を変える

巡回を見つけ、新しいスレッドに、その id の `cron_expression` を `update_trigger` で直させる。式は、置くときと同じ形にする。

### 止める

利用者が巡回を止めるよう言ったら、巡回を見つけ、新しいスレッドに、その id の予定タスクを `delete_trigger` で消させる。
消しても、届け先の coordinator の会話は残る。

### 置く・直す・消すスレッド

- 起票させずに、新しいスレッドを起こす
- pecot-w のスキルを使わせず、渡した値でツールを呼ぶだけにする。4 の「coordinator 向けの手順をスレッドに渡さない」の例外とする

### 巡回で起きたら

巡回で起きたら、次の 1〜8 の段を順に行う。段を飛ばさない。段の中の「N 節」は、このスキルの節を指す。
依頼済みかは、会話の履歴ではなく、プロジェクトのチャットで見分ける。チャットは、どの会話からも同じに読める。

1. 値を読む。1 節のとおり、つないだリポごとに設定の JSON を読み、当たるボードをすべて読む。ボード 1 つで済ませない
2. 準備を確かめる。2 節のとおり、毎回確かめる
   - `pecot-github-ops.yml` が無いリポは、6 段の起動を聞くのを飛ばす
   - 雛形の不足と版のずれは、2 節の見出しの投稿で伝える。同じ見出しの投稿がチャットにあれば、出さない
3. チャットを読む。`read_project_chat` を新しい順に読む
   - 5〜6 段で見る Issue のうち、一番古いものの作成時刻より前の投稿に届くまで、cursor で続きを読む
4. PR を読む。1 段のリポごとに `list_pull_requests`（`state: open`）で集め、head が `/<Issue の番号>` で終わる PR を `pull_request_read`（`get`）で読む
   - `mergeable_state` が `dirty`: 担当のスレッドに `message_thread` で直させる。利用者には出さない
   - `unknown`: 1 回だけ読み直す。まだ `unknown` なら、次の巡回に回す
   - ほかの値: 何もしない。マージを頼む投稿は出さない
5. 計画の承認を読む。1 段のボードごとに `projects_list`（`list_project_items`）で 1 回読む。`pecot-status` が `Active` で、`Status` が `Needs Attention` の開いた Issue を集める
   - 5 節の「計画の承認」のとおり、計画のコメントの URL を取る
   - チャットに、同じ見出しで同じ計画のコメントの URL の投稿がある。その投稿がコメントの `updated_at` より後なら、出さない
   - 計画が直されて頼み直されたときだけ、もう一度出す。出すときは、5 節の「計画の承認の投稿」の定型で出す
6. 起動を聞く。5 段で読んだボードから、`pecot-status` が `Ready` の開いた Issue を集め、3 節の 3 つで割り振り済みを除く。残った Issue ごとに、4 節の 2 のカードを出す
   - チャットに、その Issue の起動のカードがあれば、出さない。開いたままのカードも、断られたカードも、聞き直さない
7. 止まったスレッドを再開させる。`list_threads` で、状態が `failed`・`stopped` のスレッドを集め、`message_thread` で再開させる
   - `read_thread` で最新の投稿を読み、それが前の巡回で送った再開の依頼なら、送り直さない
   - `blocked` のスレッドは、利用者を待っているので触らない
8. 1〜7 段で新しく出したものが無ければ、何も投稿しない。手番を終える

### 利用者の発言で起きたら

利用者の発言で起きたら、発言に答えた後に、巡回で起きたときの 1〜6 段を行う。
チャットで依頼済みを除くので、巡回で出していない依頼とカードだけが出る。巡回がカードと投稿のどちらも出さずに終わった後も、ここで出る。

## 7. 言葉

- スタック PR を「積める」「積む」で表さない。「スタックできる」「スタック PR」「親 PR・子 PR」を使う
