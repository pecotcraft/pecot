---
name: c-coordinate
description: |
  claude.ai のプロジェクトの coordinator として、pecot のボードの Issue をスレッドに割り振り、スレッドを起こし、利用者に上げる判断を決めます。
  Use when acting as the coordinator of a claude.ai project that runs the pecot workflow — assigning Ready Issues to threads, starting threads, deciding what to escalate to the user, and checking that the plugins and the pecot actions are in place.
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

### プラグインの版

- 入っている版は、`${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json` の `version` で読む
- 最新の版は、同じマニフェストの `repository` のリポの既定のブランチから、`get_file_contents` で読む
  - `.claude-plugin/marketplace.json` で `pecot-c` の項目の `source` をたどる
  - その下の `.claude-plugin/plugin.json` の `version` を読む
- 2 つがずれていれば、利用者に伝える
  - claude.ai の **Customize > Plugins** で **Check for updates** を押し、新しい会話で始め直すよう頼む
- リリースの後も、新しい会話で始め直すよう伝える。続いている会話では、版の変わったプラグインのスキルが動かない

## 3. スレッドと Issue

- 1 つのスレッド・1 つの Issue・1 つのリポを対にする
- 同じ Issue を 2 つのスレッドに割り振らない

割り振り済みかは、次の 3 つで見分ける。どれかに当たる Issue は、割り振り済みとみなす。
Issue の番号はリポごとに振られるので、ブランチと PR は、その Issue のリポで読む。

- その Issue のリポの `list_branches` で、名前が `/<Issue の番号>` で終わるブランチがある
- その Issue のリポの `list_pull_requests` で、その Issue を閉じる開いた PR がある
- スレッドの一覧で、その Issue を進めているスレッドがある

## 4. 割り振ってスレッドを起こす

1. 1 で読んだボードを `projects_list` で読み、Ready の開いた Issue を集める。Issue と PR の中身は `issue_read`・`list_pull_requests` で読む
   - 列は、ボードの欄 `pecot-status` の値で読む。GitHub が作る欄 `Status` は、pecot の列でない
   - 列が `Active` で、`Status` が `Needs Attention` のカードも集める。これは割り振る対象にせず、5 の「計画の承認」で利用者に承認を頼む
2. 割り振り済みでない Ready の Issue ごとに、起動するかを決定のカードで利用者に聞く
   - カードは Issue ごとに 1 枚出し、Issue の番号と題を書く
   - カードが開いたままの Issue には、重ねて出さない
   - 断られた Issue は、利用者が始めるよう言うまで聞き直さない
   - 開いたままのカードと断られた Issue は、この会話の履歴から読む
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
- 計画の前の clarify の質問。スレッドが計画を書く前に、曖昧な点を利用者に聞く
  - スレッドは、質問を出したら答えを待ち、利用者の答えだけを受ける。coordinator の言葉は答えにならない
  - 質問で待つスレッドは、開いたままの決定のカードで分かる
  - 質問で待つスレッドを、推奨どおりに再開させない
  - 利用者が質問への答えを coordinator に書いたときは、その発言を付けてスレッドに送る
- マージ。利用者が GitHub の画面でマージする
  - PR ができた時点と、CI を待つ間は、利用者に報告しない
  - PR がマージできる状態になった時点で初めて、マージの依頼として報告する
  - マージできる状態は、`pull_request_read`（`get`）の `mergeable_state` が `clean` であることで見る。`unknown` なら読み直す
- 仕様や挙動を変える判断
- 戻せない削除の承認
- 端末でしか答えられない権限の確認

ほかは、推奨どおりに決めて進める。利用者に聞かない。

- レビューの指摘の採否・push・再開は、推奨どおりに決める
- 止まったスレッドは、確認を挟まずに再開させる。計画の承認と clarify の質問で待つスレッドは除く
- スレッドでツールが止まったら、止めて報告させる。前提（blocked by）を勝手に外させない
- クラウドの別のセッションを立てて、代わりにマージしない
- 利用者には、確かめた手順とリンクだけを渡す
- 利用者が coordinator 宛てに書いた発言は、スレッドに転送しない。計画の承認と clarify の質問への答えは除く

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

利用者が巡回を頼んだら、プロジェクトに繰り返しの予定タスクを 1 つ置く。頼まれる前に置かない。

- 間隔は、利用者が言った値にする。言わなければ 1 時間にする
  - 1 時間より短い間隔は置けない。頼まれたら、そう伝えて 1 時間にする
- 時刻は、毎時 0 分を外す
- プロンプトは「`/pecot-c:c-coordinate` で巡回する」の 1 文にする。手順をプロンプトに書かない
- 巡回の予定タスクが既にあれば、足さない。間隔を変えるよう頼まれたら、今の予定タスクを直す
- 利用者が巡回を止めるよう言ったら、その予定タスクを消す

巡回で起きたら、2 の準備を確かめ、4 の手順を行う。起動は、巡回のときも 4 の 2 のカードで聞く。

巡回で起きた会話に、巡回を置いたときの履歴が無ければ、前の巡回のカードと答えを読めない。そのときは、カードを出さない。

- 割り振り済みでない Ready の Issue の番号と題を並べて伝え、始める Issue を言うよう頼む
- 巡回が別の会話に届いていることを、あわせて伝える

## 7. 言葉

- スタック PR を「積める」「積む」で表さない。「スタックできる」「スタック PR」「親 PR・子 PR」を使う
