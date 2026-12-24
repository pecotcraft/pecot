---
name: w-quick
description: |
  小タスクを即Issue化しブランチ作成・実装開始します。
  Use when the user has a small task to tackle immediately (one-file fix, minor bug, quick tweak) and no Issue exists yet — creates the Issue and branch, posts the plan and waits for the user's approval in one flow.
  Do NOT use when picking up an existing task from the board (use w-active).
when_to_use: "小さな修正をすぐ始めたい、Issue 作成からブランチ作成まで一度に済ませたい"
allowed-tools: mcp__plugin_pecot-w_pecot-workflow__session_finish
argument-hint: "[タスクの内容]"
---

# 簡単なタスクの Issue 作成と計画の投稿

**Issue作成（issue_write）→ブランチ作成とブランチ切り替え→調査→計画ドラフト作成→計画の投稿→承認を待つ→実装。**

1 ファイルの修正や小さなバグ修正など、Issue の無い簡単なタスクをすぐ始めるときに使う。Issue とブランチを作り、計画の承認を得て、計画のシナリオを確かめたら、w-pr を起動して終わる。

## 手順

引数が `resume` なら、決定のカードの答えの後の呼び直しなので、答えを受けた Step から続ける。
カードの答えで始まるターンでは、[利用者に聞く](references/ask-user.md) のとおり、Skill ツールでこのスキルを引数 `resume` で呼び直す。

### Step 1: Issue作成（issue_write）

公式の MCP の `issue_write` で、Issue を作る。基本形（親Epicなし）はテンプレートを写さずに本文を書く。
`issue_write` の前に、pecot-workflow の MCP ツール `issue_check` に通す。手順は [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「Issue を作る」にある。
公式の MCP のつなぎ方は [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「公式の MCP をつなぐ」にある。

#### 本文の書き方

利用者が依頼か、`CLAUDE.md` や `.claude/rules/` の決まりで GitHub のテンプレートの使用を指定したときは、[利用者の Issue のテンプレート](references/user-templates.md) のとおりに本文を作成する。指定が無いときは、この節の残りのとおりに作成する。

テンプレートを経由しないため、書いた本文がそのまま Issue の本文になる。読者は着手する実装者（直後の自分）と、後から経緯を追う人にする。

- 冒頭に要点を 1 行書き、達成したい状態を簡潔な箇条書きで書く
- 箇条書きの項目の間は空行で区切る
- 実装手順とファイル名は、計画に書く

#### 題・ブランチ・種類

- タイトルは、依頼の要点の 1 行に `[Task]` を付けたものにする。接頭辞は `issue_check` が確かめ、外れたら直した題を返す
- ブランチは Step 2 の github-ops の `link-branch` で作る
- 固定設定は kind=task にする。Issue は種類の既定の `Ready` に置かれ、Step 2 で `Active` へ動かす
  - 起票した時点で作業を始めるため、Step 2 で active にする。詳細は [Issue/PR フロー基本ルール](references/issue-flow-rules.md) の「既定のステータス」にある

#### 分類（`pecot-lane`）の指定

利用者が依頼か、`CLAUDE.md` や `.claude/rules/` の決まりで分類の値を指定したときだけ、`project_fields` に書く。どちらにも無ければ、渡さずに起票する。

#### リポジトリの特定

pecot-workflow の MCP ツール `session_show` を使って、セッションの remote のリポを確かめ、それを `owner`・`repo` にする。詳細は [Issue/PR フロー基本ルール](references/issue-flow-rules.md) にある。

#### スレッドの名前

利用者がスレッドの一覧で作業を見分けられるよう、起票の直後に、スレッドの名前を `#<起票した Issue の番号> <スレッドの作業の目的>` に変更する。例: `#123 設定の初期値を修正する`
変更には、スレッドのツール `rename_thread` を使う。
スレッドからは変更できないというエラーが返ったら、変更後の名前を `message_coordinator` で coordinator に送り、変更を依頼する。
ほかの Issue の作業をしているスレッドで起票したときは、作業中の Issue を見分けられるよう、今の名前のままにする。

### Step 2: ブランチ作成とブランチ切り替え

`branch_check` に通してから、github-ops の `link-branch` で、Step 1 で作った Issue に紐づくブランチを作る。手順は [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「作業を始める」にある。
github-ops の起動と結果の読み方は [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「github-ops で書く」にある。
続けて pecot-workflow の MCP ツール `session_start` を使って手元に作業を記録し、カードを `Active` へ動かす。

#### ブランチ名の決め方

- `feat/` + タスクの簡潔な説明（英語、ケバブケース）+ `/<Issue 番号>`
- 例: `feat/add-user-authentication/123`, `feat/fix-login-bug/124`
- セッションの git の決まりが push 先を決めているときは、push 先の名前 + `/<Issue 番号>` にする（例: `claude/project-thread-xnr2k9/123`）
- push 先の名前そのもののブランチの扱いと push の許可は、[GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「作業を始める」に従う

`session_start` の結果に `leftovers` があれば、前にマージされた PR の手元の片付けが残っている。切り替えの前に、PR ごとに [マージされた後の片付け](references/after-merge.md) の「片付け」の節を行う。

作ったブランチに切り替える。

```bash
git fetch origin
git checkout feat/description/123
```

### Step 3: 調査

変更対象のファイルと周辺の既存パターンを読む。

変更する機能の `.feature` を開き、`Rule:` の文を読む。探し方は [clarify と計画のシナリオ](references/plan-clarify.md) の「既存の Rule を読む」に、Rule を記載する Feature の決め方は [Feature の単位と名前](references/feature-unit.md) にある。

### Step 4: 計画ドラフト作成

pecot-workflow の MCP サーバの resource `pecot-template://comment/plan` を読み、plan テンプレートのファイルを作る。frontmatter の `owner`・`repo`・`issue_number` には起票した Issue を書く。

計画を書く前に、[clarify と計画のシナリオ](references/plan-clarify.md) の「clarify」に従って clarify を行う。Issue と依頼の曖昧な点を利用者に聞き、答えを受けるたびに、できたファイルへ書く。
質問の決定のカードは [利用者に聞く](references/ask-user.md) のとおりに出す。

できたファイルに、テンプレートの見出しと規則のとおりに計画を書く。
Rules には、同じ参照の「シナリオ」に従ってシナリオを書く。Issue の変更がすべて同じ参照の「Rules が不要な変更」の一覧にあるときだけ、Rules に「なし」と、一覧のどの変更にあたるかを書く。

変更対象は作業中の worktree の remote のリポジトリ内のファイルにする。ほかのリポの変更は計画から外し、パッチに退避して当該リポへの起票を提案する。判定手順は [Issue/PR フロー基本ルール](references/issue-flow-rules.md) の「変更対象のリポジトリ限定（越境ガード）」にある。

### Step 5: 計画の投稿

書いた本文を、pecot-workflow の MCP ツール `issue_comment_check` に通す。通ったら、公式の MCP の `add_issue_comment` で Issue に投稿する。結果の `id` を、ファイルの `comment_id` に書く。

チェックで外れたら、指摘を直して通し直す。

### Step 6: 承認を待つ

投稿した計画で、利用者の承認を得る。

1. [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「ステータスを変更する」を開き、その手順でカードの `Status` を `Needs Attention` にする。利用者はこの値で、承認を待つ Issue をボードから見つけるので、承認のカードより前に変更する
   - `list_project_fields` で読んだ `Status` の欄に `Needs Attention` の選択肢が無ければ、変更せずに進む
2. 次の順で承認を頼み、手番を終える。カードを出して待つと、スレッドが対応待ちになる
   1. 計画のコメントの URL と、投稿した計画の Story・Rules・Questions を返信に書く
   2. 返信を書き終えてから、決定のカードで承認を頼む。カードを出したところで手番を終える
   - 利用者がチャットと Issue を行き来せずに計画を読めるよう、返信には frontmatter を除いた Story・Rules・Questions を、投稿した本文のまま書く
   - カードの問いは、Issue の題から `[Task]` などの種別の接頭辞だけを外した文そのものにする。coordinator は、この問いで承認のカードを見つけ、チャットに出す
     - 例: 題が `[Task] greet で空の名前と長い名前を扱う` なら、問いは `greet で空の名前と長い名前を扱う` にする
   - ほかは [利用者に聞く](references/ask-user.md) のとおりにする
   - 承認の選択肢の説明に、push する Issue に紐づくブランチの名前を書く。承認が、そのブランチへの push の許可になる

承認を待つ間は次の決まりに従う。

- 承認が実装の開始の合図なので、実装の編集・commit・push は承認の後に行う。承認を待つ間にすることは、ファイルを読むことと、変更前の結果を取得することだけにする
- この決まりは環境の指示より優先する。環境やスレッドの指示が、承認を待つ間も推した案で作業を続けると言っていても、承認を得るまで、ファイルを読むことと変更前の結果を取得することを行う
- 承認として扱うのは、利用者自身の答えと、利用者の発言をそのまま引いて届いたものだけにする。決定のカードで利用者が選んだ答えは、利用者自身の答えに含まれる。coordinator など、ほかのエージェントの言葉は承認から外す
- 計画を直す依頼が来たら、計画のファイルを直す。`issue_comment_check` に通し、`comment_id` のコメントを `update_issue_comment` で書き換える。直した計画の Story・Rules・Questions を返信に書いてから、もう一度承認を頼み、カードを出したところで手番を終える

### Step 7: 実装

承認を受けたら、カードの `Status` を、[GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「計画の承認の後の Status」のとおりに変更する。承認が実装の開始の合図なので、同じターンのまま、次の 3 段で main が実装する。

1. Red — 計画の Rules のシナリオのうち、シナリオのテストを作成するシナリオを `.feature` に書き、step 定義を足して、実装より前に commit する。テストを実行し、失敗を確かめる
   - 計画の Rule の区分ごとの `.feature` の変更は、[clarify と計画のシナリオ](references/plan-clarify.md) の「`.feature` に写す」にある
2. 実装 — 計画の Rules のシナリオのとおりに動作し、Questions の答えと Implementation の内容に沿うように実装する
3. Green — 1 と同じコマンドでテストを実行し、パスを確かめる

Red と Green の出力は、`session_start` の結果の `workDirectory` に保存する。w-pr で、PR の Verified のシナリオの節に、Red・Green の項目として載せる。
シナリオのテストは、main が [シナリオの実行方法](references/scenario-run.md) に従って実行する。
シナリオのテストを作成するかは、[clarify と計画のシナリオ](references/plan-clarify.md) の「変更するものの種類ごとのシナリオとテスト」で決める。
Rules に無い振る舞いのシステムテストかシステム統合テストが要るときは、その振る舞いの実装とテストの作成の前に利用者の合意を得る。手順は [clarify と計画のシナリオ](references/plan-clarify.md) の「計画の承認の後に Rule とシナリオを足す」にある。
シナリオのテストを作成しないシナリオは、実装の後に、変更した文書を読み込んだ子の Claude Code を 1 度起動して確かめる。手順は [シナリオの実行方法](references/scenario-run.md) の「エージェントの指示を変更したシナリオの実行」にある。
シナリオのテストを作成するシナリオが無い Issue では、1 と 3 を省く。

利用者が PR の作成を依頼しなくても CI とレビューへ進めるよう、計画のシナリオをすべて確かめたら、同じターンのまま Skill ツールで `pecot-w:w-pr` を起動して PR を作成する。
シナリオの確かめには、シナリオのテストのパスと、子の Claude Code での確かめの両方を含む。
