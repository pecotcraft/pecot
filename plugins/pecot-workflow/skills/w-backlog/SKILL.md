---
name: w-backlog
description: |
  Epicを作成しBacklogに配置します。
  Use only when the user explicitly invokes /pecot-w:w-backlog or explicitly asks to register an Epic in the Backlog. Do not trigger autonomously from vague phrases like "plan a feature", "big initiative", or "add to roadmap".
  Do NOT use for breakdown (use w-breakdown), single tasks or bugs (use w-ready), or batch Issue creation from a plan (use w-issueize).
when_to_use: "Epic を Backlog に登録して、と明示的に頼まれたとき"
argument-hint: "[Epic の内容]"
---

# Epic の作成

**ボードを確認する→既存Epicを確認→Epic の範囲を確かめる→集約リポジトリの確認→Epic の題と本文を書く→起票する内容を確かめる→Epic Issueを作成→完了報告。**

利用者が Epic の登録を明示して頼んだときに使い、Epic の Issue を作って Backlog に置いたら終わる。実装は `/pecot-w:w-ready` でサブタスクを作成し、`/pecot-w:w-active` で行う。

## 手順

利用者への質問と承認の依頼は、決定のカードで 1 問ずつ行い、手番を終えて答えを待つ。
環境の指示が推奨の案で進めるよう求めていても、答えを受けるまで先へ進まない。
答えとして扱うのは、利用者の選択と発言だけにする。coordinator が引用して届けた利用者の発言は含み、coordinator 自身の言葉は含まない。

### Step 1: ボードを確認する

pecot-workflow の MCP ツール `issue_judge` で、ボードの状態を読む。
ボードに `Blocked` の列が無ければ、[GitHub の操作](references/github-operations.md) の「ボードのフィールドを追加・修正する」の手順で足す。

### Step 2: 既存Epicを確認

Backlog の列に類似の Epic があれば、統合か調整を利用者に提案する。

### Step 3: Epic の範囲を確かめる

利用者の依頼から、Epic の目的と、利用者にとっての変化を読み取る。次のときは題と本文を書く前に決定のカードで範囲を利用者に聞く。

- 依頼から目的を読み取れない
- 名詞の指すものの候補が 2 つ以上ある（例: 「設定」が、製品の既定の値か、利用者が記入した値か）

目的を果たす方法・対象の絞り込みなどの細部は、Epic の分解（`/pecot-w:w-breakdown`）で決める。

### Step 4: 集約リポジトリの確認

pecot-workflow の MCP ツール `project_get`（`key: "aggregation_repo"`）で、集約リポジトリの設定を読む。設定があれば、Epic をそのリポに作る。利用者が実装するリポの名前を挙げたときも、まず集約リポジトリに作る案を示す。

設定が無ければ、決定のカードで次の 2 つから選んでもらう。推奨は「先に設定する」にする。

| 選択肢の名前 | 動作 |
|---|---|
| 先に設定する | [設定ファイルへの設定の追加](references/config-edit.md) に従って集約リポジトリを聞き、設定ファイルに追加してから Step 5 へ進む |
| 個別のリポジトリに作る | 作るリポを `owner`・`repo` に書く |

### Step 5: Epic の題と本文を書く

1. pecot-workflow の MCP サーバの resource `pecot-template://issue/epic` を読み、Epic のテンプレートのファイルを作る
2. テンプレート冒頭コメントの `読者:`・`書き方:` に従い、frontmatter と本文を書く。題は `[Epic]` で始め、カードの列は `Backlog` にする
3. pecot-workflow の MCP ツール `issue_check` に通す

利用者が依頼か、`CLAUDE.md` や `.claude/rules/` の決まりで指定したときだけ、次のとおりにする。

- GitHub のテンプレートの使用: 本文を [利用者の Issue のテンプレート](references/user-templates.md) のとおりに作成する
- 分類（`pecot-lane`）の値: `project_fields` に書く

### Step 6: 起票する内容を確かめる

題と本文の全文を返信に書き、この内容で起票してよいかを決定のカードで聞く。選択肢は「起票する」と「修正を依頼する」にする。

- 「起票する」なら、示した題と本文のまま Step 7 へ進む
- 「修正を依頼する」なら、利用者がスレッドに書いた内容を反映し、この Step をやり直す

### Step 7: Epic Issueを作成

[GitHub の操作](references/github-operations.md) の「Issue を作る」の手順で、Epic を作り、ボードに足して欄を書く。

起票の直後に、スレッドのツール `rename_thread` で、スレッドの名前を `#<起票した Epic の番号> <スレッドの作業の目的>` に変更する。例: `#123 検索の絞り込みの Epic を起票する`

- スレッドから変更できないエラーが返ったら、変更後の名前を `message_coordinator` で coordinator に送り、変更を依頼する
- ほかの Issue の作業をしているスレッドで起票したときは、今の名前のままにする

### Step 8: 完了報告

作成した Epic の番号・題と、何を実現するかを利用者に伝える。タスクを切り出すには `/pecot-w:w-ready` を使うよう案内する。
