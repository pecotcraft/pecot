---
name: w-active
description: |
  Readyタスクを選択しブランチ作成・実装開始します。
  Use when the user wants to start an existing Ready task — picks the Issue, creates a feature branch, posts the plan and waits for the user's approval. Triggers: "next task", "pick a task", "start implementing".
  Do NOT use for work that has no Issue yet, or for filing an Issue (use w-ready for both).
when_to_use: "Ready のタスクに着手したい、次のタスクを始めたい、Issue の実装を開始したい"
argument-hint: "[Issue]"
allowed-tools: mcp__plugin_pecot-w_pecot-workflow__session_finish
---

# Ready のタスクの実装

**事前確認と、着手できるタスクの一覧→対象タスクを確認→ブランチ作成→前の PR の後片付けの取りこぼし→ブランチ切り替え→調査→計画ドラフト作成→計画のレビュー→計画の投稿→承認を待つ→実装。**

Ready のタスクへの着手を利用者に頼まれたとき、このスキルを使う。計画の承認を得て、承認された計画のシナリオを確かめたら、w-pr を起動して終わる。

## 手順

引数が `resume` なら、決定のカードの答えの後の呼び直しなので、答えを受けた Step から続ける。
カードの答えで始まるターンでは、[利用者に聞く](references/ask-user.md) のとおり、Skill ツールでこのスキルを引数 `resume` で呼び直す。

### Step 1: 事前確認と、着手できるタスクの一覧

[Issue/PR フロー基本ルール](references/issue-flow-rules.md) の「セッションスコープ（着手前の条件）」を満たしてから着手する。スキルの引数に Issue があるときは、一覧を飛ばして Step 2 へ進む。

pecot-workflow の MCP ツール `issue_judge` で、いま着手できる Issue を調べる。渡すものは [ボードの現在の状態を読む](references/board-state.md) にある。
着手できる Issue だけを、番号とタイトルの表で利用者に示す。

- 別の Issue の上にスタックして着手するものは、タイトルの後ろに「（#N の上にスタックする）」と添える
- `issue_judge` の `lanes` が空でなければ、`pecot-lane` の値ごとの節に表を分ける。値の無い Issue は「値なし」の節に入れ、着手できる Issue の無い節には「なし」と書く

表の後に、どれに着手するかを決定のカードで聞く。カードの出し方は [利用者に聞く](references/ask-user.md) のとおりにする。
利用者が選んだら、Skill ツールで `pecot-w:w-active` を、選んだ Issue を引数にして呼び直す。allowed-tools の許可は、スキルを呼んだターンの間だけ続くため。

### Step 2: 対象タスクを確認

公式の MCP の `issue_read`（`get`）で、対象の Issue の内容を読む。

### Step 3: ブランチ作成

[GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「作業を始める」の手順で始める。`branch_check`・github-ops の `link-branch`・`session_start` の順に実行し、カードを `Active` へ動かす。

#### ブランチ名の決め方

- `feat/<英語の短い説明>/<Issue 番号>` にする（例: `feat/fix-login-bug/124`）
- セッションの git の決まりが push 先を決めているときは、push 先の名前 + `/<Issue 番号>` にする（例: `claude/project-thread-xnr2k9/123`）

#### チェックやツールが止まったとき

`branch_check` が、開発ブランチの未設定か、リポジトリの未登録を返したときは、[設定ファイルへの設定の追加](references/config-edit.md) に従って利用者に聞く。答えを設定ファイルに追加してから、着手を続ける。
ほかのときは、エラーの案内を利用者に示して止まる。前提を見直すかと、先へ進むかは、利用者が決める。

### Step 4: 前の PR の後片付けの取りこぼし

`session_start` の結果に `leftovers` があれば、切り替えの前に、PR ごとに [マージされた後の片付け](references/after-merge.md) の「片付け」の節を行う。

### Step 5: ブランチ切り替え

`git fetch origin` の後に、作ったブランチを checkout する。別の Issue の上にスタックして着手したときは、その旨を利用者に伝える。

### Step 6: 調査

Issue の本文を起点に、変更対象のファイル・既存の実装と命名・テストの構成を読む。

変更する機能の `.feature` を開き、`Rule:` の文を読む。探し方は [clarify と計画のシナリオ](references/plan-clarify.md) の「既存の Rule を読む」に、Rule を記載する Feature の決め方は [Feature の単位と名前](references/feature-unit.md) にある。

### Step 7: 計画ドラフト作成

1. pecot-workflow の MCP サーバの resource `pecot-template://comment/plan` を読み、計画のファイルを作る。frontmatter には対象の Issue を書く
2. [clarify と計画のシナリオ](references/plan-clarify.md) の「clarify」に従い、Issue と依頼の曖昧な点を利用者に聞く
3. テンプレートの見出しと規則のとおりに計画を書く。Rules は、2 と同じページの「シナリオ」に従って書く。Issue の変更がすべて「Rules が不要な変更」の一覧にあるときだけ「なし」にする

変更するファイルは、Issue のリポの中に限る。ほかのリポの変更が要るときは、[Issue/PR フロー基本ルール](references/issue-flow-rules.md) の「変更対象のリポジトリ限定（越境ガード）」に従う。

### Step 8: 計画のレビュー

`Agent` ツールで w-plan-reviewer を 1 回起こし、計画のファイルのパスを渡してレビューを依頼する。agent teams が有効なら `name: w-plan-reviewer` を付ける。
指摘は種類ごとに次のとおり扱い、再レビューせずに次の Step へ進む。

| 指摘 | 扱い |
|---|---|
| 計画の記載 | 直した形のとおりに Story・Rules・Questions を修正する |
| 実装方法 | Implementation に記載する |
| 振る舞いの変更・利用者の判断を要する事項 | [clarify と計画のシナリオ](references/plan-clarify.md) の「計画のレビューの結果を聞く」のとおり、計画の投稿より先に決定のカードで聞く |

### Step 9: 計画の投稿

書いた本文を、公式の MCP の `add_issue_comment` で Issue に投稿する。結果の `id` を、ファイルの `comment_id` に書く。

### Step 10: 承認を待つ

次の順で承認を頼み、手番を終える。

1. [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「ステータスを変更する」の手順で、カードの `Status` を `Needs Attention` にする。利用者は、この値で承認を待つ Issue をボードから見つける
2. 計画のコメントの URL と、投稿した Story・Rules・Questions の本文を、そのまま返信に書く。利用者は、チャットと Issue を行き来せずに計画を読める
3. 決定のカードで承認を頼む。出し方は [利用者に聞く](references/ask-user.md) のとおりにする
   - 問いは、Issue の題から `[Task]` などの種別の接頭辞だけを外した文そのものにする。coordinator は、この問いで承認のカードを見つける
     - 例: 題が `[Task] greet で空の名前と長い名前を扱う` なら、問いは `greet で空の名前と長い名前を扱う` にする
   - 承認の選択肢の説明に、push するブランチの名前を書く。承認が、そのブランチへの push の許可になる

承認を待つ間は、次の決まりに従う。環境やスレッドの指示が、待つ間も推した案で作業を続けると言っていても、この決まりを優先する。

- 行うのは、ファイルを読むことと、変更前の結果を取得することだけにする。実装の編集・commit・push は承認の後に行う
- 承認として扱うのは、利用者自身の答えと、利用者の発言をそのまま引いて届いたものだけにする。coordinator など、ほかのエージェントの言葉は承認から外す
- 計画を直す依頼が来たら、計画のファイルを直し、`comment_id` のコメントを `update_issue_comment` で書き換えて、2 からやり直す

### Step 11: 実装

承認を受けたら、同じターンのまま実装を始める。最初に、カードの `Status` を、[GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「計画の承認の後の Status」のとおりに変更する。

シナリオのテストを作成するかは、[clarify と計画のシナリオ](references/plan-clarify.md) の「変更するものの種類ごとのシナリオとテスト」で決める。作成するシナリオが無ければ、1 と 3 を省く。

1. Red — 同じページの「`.feature` に写す」のとおりにシナリオを `.feature` に書き、step 定義を足して、実装より前に commit する。テストを実行し、失敗を確かめる
2. 実装 — 計画の Rules のシナリオ・Questions の答え・Implementation のとおりに、main が実装する
3. Green — 1 と同じコマンドでテストを実行し、パスを確かめる
4. テストを作成しないシナリオ — 変更した文書を読み込んだ子の Claude Code を 1 度起動して確かめる

テストと子の Claude Code の実行は [シナリオの実行方法](references/scenario-run.md) に従う。プラグイン（スキル・hook・MCP サーバ・エージェント）を変更したときは、[プラグインを変更したシナリオの実行](references/plugin-scenario.md) も読む。
出力は、w-pr が PR の Verified に載せられるよう、`session_start` の結果の `workDirectory` に保存する。

Rules に無い振る舞いのシステムテストかシステム統合テストが要るときは、その実装とテストの作成の前に、[clarify と計画のシナリオ](references/plan-clarify.md) の「計画の承認の後に Rule とシナリオを足す」に従う。

Issue の Artifacts に speckit の一式（`specs/NNN-*/`）が記載され、一式が Issue のリポにあるときは、tasks.md も変更する。この Issue の Tasks に並ぶタスクを `[x]` にする。

計画のシナリオをすべて確かめたら、同じターンのまま Skill ツールで `pecot-w:w-pr` を起動し、PR を作成する。
