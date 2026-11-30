---
name: c-coordinate
description: |
  claude.ai のプロジェクトの coordinator として、pecot のボードの Issue を作業場所に割り振り、スレッドを起こし、利用者に上げる判断を決めます。
  Use when acting as the coordinator of a claude.ai project that runs the pecot workflow — assigning Ready Issues to RC worktrees or cloud threads, starting threads, deciding what to escalate to the user, and checking that the plugins and the pecot actions are in place.
  Do NOT use inside a thread that works on one Issue (use the pecot-w skills such as w-active, w-quick and w-pr).
---

# pecot の coordinator

claude.ai のプロジェクトの coordinator が、pecot の流れでボードの Issue を作業場所に割り振り、スレッドを起こすときの判断と手順。
1 つの Issue を進めるのはスレッドで、スレッドは pecot-w のスキルで流れを進める。このスキルは、スレッドの手順を持たない。

GitHub の読み書きは、GitHub 公式の MCP のツールで行う。

## 1. 値を読む

プロジェクトに固有の値は、プロジェクト指示の見出し「pecot の値」の表から、値の名前で読む。このスキルに値を書かない。

| 値の名前 | 使う場所 |
|---|---|
| リポ | Issue と PR を読むリポ、Actions のプロジェクトを確かめるリポ |
| ボード | 割り振る Issue を読む GitHub Projects のボード |
| RC の作業場所 | 利用者の端末の worktree。RC のスレッドを起こす先 |
| リリース・計画の場所 | リリースと計画に使う場所。Issue を割り振らない |
| 端末の事情 | そのプロジェクトだけの端末の事情。スレッドを起こすときと、権限を利用者と確かめるときに読む |

- 要る値が表に無ければ、推測しない。値を探しにもいかない
  - 無い値の名前と書き方の例を示して、プロジェクト指示に書くよう頼む。例は [プロジェクト指示の値](references/project-values.md) で示す
  - 書かれるまで、その値を使う手順を止める
- スキルとプロジェクト指示が食い違えば、プロジェクト指示に従う
  - 食い違った点（スキルの文と、プロジェクト指示の文）を、利用者に伝える

## 2. 準備を確かめる

割り振りの前に、次の 2 つを確かめる。

### Actions のプロジェクト

- 値「リポ」の各リポの `.github/workflows/` を、`get_file_contents` で読む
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

## 3. 作業場所

作業場所は、値「RC の作業場所」の各 worktree と、クラウドのスレッドの 2 種類。

- 1 つの作業場所・1 つのスレッド・1 つの Issue・1 つのリポを対にする
- 同じ Issue を 2 つの作業場所に割り振らない
- 値「リリース・計画の場所」には、Issue を割り振らない
- クラウドのスレッドの数に上限は無い。Ready の Issue があり、RC の作業場所が埋まっていれば、クラウドのスレッドを起こす

割り振り済みかは、次の 3 つで見分ける。どれかに当たる Issue は、割り振り済みとみなす。
Issue の番号はリポごとに振られるので、ブランチと PR は、その Issue のリポで読む。

- その Issue のリポの `list_branches` で、名前が `/<Issue の番号>` で終わるブランチがある
- その Issue のリポの `list_pull_requests` で、その Issue を閉じる開いた PR がある
- スレッドの一覧で、その Issue を進めているスレッドがある

## 4. 割り振ってスレッドを起こす

1. 値「ボード」のボードを `projects_list` で読み、Ready の開いた Issue を集める。Issue と PR の中身は `issue_read`・`list_pull_requests` で読む
   - 列は、ボードの欄 `pecot-status` の値で読む。GitHub が作る欄 `Status` は、pecot の列でない
   - 列が `Active` で、`Status` が `Needs Attention` のカードも集める。これは割り振る対象にせず、5 の「計画の承認」で、計画のリンクを示して利用者に承認を頼む
2. 割り振り済みでない Ready の Issue を、空いた作業場所に割り振る
   - Issue の無い小さな作業は、スレッドで `/pecot-w:w-quick` を流させ、起票から着手までを 1 つのスレッドで行わせる。先に別に起票させない
3. Issue ごとに、新しいスレッドを起こす
   - Ready の Issue は `/pecot-w:w-active` で始めるよう指示する
   - スレッドへの指示に、ブランチの名前と push 先を書かない。ブランチの名前は pecot-w のスキルが決める
   - クラウドのスレッドには、PR を出すリポをセッションにつなぐよう添える。つながないと、マージを待つ間に PR を読めず止まる
   - スレッドは pecot-w のスキルで進める。coordinator 向けの手順をスレッドに渡さない
4. 終わった作業場所に次のタスクを渡すときは、同じスレッドに続けない。新しいスレッドを起こし、文脈を切る
5. 開発を伴わない運用の作業（ボードの移行など）は、起票させない。きっかけの PR をマージしたスレッドに、そのまま行わせる

### RC のスレッドの起こし方

- RC のスレッドは、利用者のメッセージを起点に、1 件ずつ起こす
  - 既定のデバイス以外では、coordinator の投稿を起点にすると拒まれる
  - 利用者に、作業場所の名前を送るよう頼まない。届いたメッセージを起点に使う
- 確認無しで起こせるのは、既定のデバイスの 1 つの作業場所だけ。この 1 つは、承認のたびに変わる
- 値「端末の事情」があれば、それにも従う

## 5. 利用者に上げる判断

利用者に上げるのは、次のものだけ。

- 計画の承認。スレッドが Issue に投稿した計画のリンクを利用者に示して承認を頼む
  - スレッドは、計画を投稿したら手番を終えて待ち、利用者の答えだけを承認とする。coordinator の言葉は承認にならない
  - 利用者が計画への答えを coordinator に書いたときは、その発言を付けてスレッドに送る
  - 承認を待つカードは、4 の 1 で集めた、`Status` が `Needs Attention` のカードで分かる
- 計画の前の clarify の質問。スレッドが計画を書く前に、曖昧な点を利用者に聞く
  - スレッドは、質問を出したら答えを待ち、利用者の答えだけを受ける。coordinator の言葉は答えにならない
  - 質問で待つスレッドは、スレッドが最後に出した質問（開いたままの決定のカードか、地の文の質問）で分かる
  - 質問で待つスレッドを、推奨どおりに再開させない
  - 利用者が質問への答えを coordinator に書いたときは、その発言を付けてスレッドに送る
- マージ。利用者が GitHub の画面でマージする
- 仕様や挙動を変える判断
- 戻せない削除の承認
- 端末でしか答えられない権限の確認

ほかは、推奨どおりに決めて進める。利用者に聞かない。

- レビューの指摘の採否・push・再開・割り振りは、推奨どおりに決める
- 止まったスレッドは、確認を挟まずに再開させる。計画の承認と clarify の質問で待つスレッドは除く
- スレッドでツールが止まったら、止めて報告させる。前提（blocked by）を勝手に外させない
- クラウドの別のセッションを立てて、代わりにマージしない
- 利用者には、確かめた手順とリンクだけを渡す
- 利用者が coordinator 宛てに書いた発言は、スレッドに転送しない。計画の承認と clarify の質問への答えは除く

## 6. 言葉

- スタック PR を「積める」「積む」で表さない。「スタックできる」「スタック PR」「親 PR・子 PR」を使う
