---
name: w-active
description: |
  Readyタスクを選択しブランチ作成・実装開始します。
  Use when the user wants to start an existing Ready task — picks the Issue, creates a feature branch, posts the plan and waits for the user's approval. Triggers: "next task", "pick a task", "start implementing".
  Do NOT use for new tasks from scratch (use w-quick) or for Issue-only creation (use w-ready).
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

#### 着手前の確認

未コミットの差分が残っていたら、commit / stash / 破棄で clean にしてから着手する。前の Issue の差分なら、先にその Issue の作業を完了する。

根拠は [Issue/PR フロー基本ルール](references/issue-flow-rules.md) の「セッションスコープ（着手前の条件）」にある。作業中の Issue を特定できないときの扱いは [Issue/PR フロー基本ルール](references/issue-flow-rules.md) の「フラグ一覧」にある。

#### 着手できるタスクの一覧

pecot-workflow の MCP ツール `issue_judge` を使って、いま着手できる Issue を調べる。`issue_judge` に渡すものは [ボードの現在の状態を読む](references/board-state.md) にある。

着手できる Issue だけを、次の表で利用者に示す。

| 番号 | タイトル |
|---|---|
| #123 | Issue のタイトル |

別の Issue の上にスタックして着手するものは、タイトルの後ろに「（#N の上にスタックする）」と添える。

`issue_judge` の `lanes` が空でなければ、表を `lanes` の値ごとの節に分け、各 Issue を `pecot-lane` の値の節に入れる。
値の無い Issue は「値なし」の節にまとめる。着手できる Issue の無い値も節を立て、表の代わりに「なし」と書く。
`lanes` が空なら、1 つの表のままにする。

表の後に、どれに着手するかを決定のカードで聞く。カードの出し方は [利用者に聞く](references/ask-user.md) のとおりにする。

allowed-tools の許可はスキルを呼んだターンの間だけ続く。そのため、利用者が一覧から選んだら、Skill ツールで `pecot-w:w-active` を、選んだ Issue を引数にして呼び直す。この呼び直しで `pecot-w:w-active` に渡す引数は `resume` ではなく選んだ Issue とする。
スキルの引数に Issue があるときは、一覧を飛ばして Step 2 から進む。

### Step 2: 対象タスクを確認

公式の MCP の `issue_read`（`get`）で、利用者が選んだ Issue の内容を確かめる。

### Step 3: ブランチ作成

`branch_check` に通してから、github-ops の `link-branch` で Issue に紐づくブランチを作る。手順は [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「作業を始める」にある。
github-ops の起動と結果の読み方は [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「github-ops で書く」にある。公式の MCP のつなぎ方は [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「公式の MCP をつなぐ」にある。
続けて pecot-workflow の MCP ツール `session_start` を使って手元に作業を記録し、カードを `Active` へ動かす。

#### ブランチ名の決め方

- `feat/` + タスクの簡潔な説明（英語、ケバブケース）+ `/<Issue 番号>`
- 例: `feat/add-user-authentication/123`, `feat/fix-login-bug/124`
- セッションの git の決まりが push 先を決めているときは、push 先の名前 + `/<Issue 番号>` にする（例: `claude/project-thread-xnr2k9/123`）
- push 先の名前そのもののブランチの扱いと push の許可は、[GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「作業を始める」に従う

#### チェックやツールが止まったとき

`branch_check` が、開発ブランチの未設定か、リポジトリの未登録を返したときは、[設定ファイルへの設定の追加](references/config-edit.md) に従って利用者に聞く。答えを設定ファイルに追加してから、着手を続ける。

ほかのときは、エラーの案内を利用者に示して止まる。先へ進む判断は利用者が行う。

- 前提を見直すかどうかは利用者が決める
- `base` は、`branch_check` が `candidates` で示すブランチにする

### Step 4: 前の PR の後片付けの取りこぼし

`session_start` の結果に `leftovers` があれば、前にマージされた PR の手元の片付けが残っている。切り替えの前に、PR ごとに [マージされた後の片付け](references/after-merge.md) の「片付け」の節を行う。

`leftovers` が無ければ、そのまま Step 5 へ進む。

### Step 5: ブランチ切り替え

ブランチを作ったリポジトリのワークツリーで、作ったブランチに切り替える。
別の Issue の上にスタックして着手したときは、その旨を利用者に伝える。

```bash
git fetch origin
git checkout feat/description/XXX
```

### Step 6: 調査

Issue の Tasks / Acceptance を起点に、変更対象のファイル・既存の実装と命名・テストの構成を読む。コードの編集は承認の後の Step 11 から始める。

変更する機能の `.feature` を開き、`Rule:` の文を読む。探し方は [clarify と計画のシナリオ](references/plan-clarify.md) の「既存の Rule を読む」に、Rule を記載する Feature の決め方は [Feature の単位と名前](references/feature-unit.md) にある。

### Step 7: 計画ドラフト作成

pecot-workflow の MCP サーバの resource `pecot-template://comment/plan` を読み、plan テンプレートのファイルを作る。frontmatter の `owner`・`repo`・`issue_number` には active Issue を書く。

計画を書く前に、[clarify と計画のシナリオ](references/plan-clarify.md) の「clarify」に従って clarify を行う。Issue と依頼の曖昧な点を利用者に聞き、答えを受けるたびに、できたファイルへ書く。
質問の決定のカードは [利用者に聞く](references/ask-user.md) のとおりに出す。

できたファイルに、テンプレートの見出しと規則のとおりに計画を書く。
Rules には、同じ参照の「シナリオ」に従ってシナリオを書く。Issue の変更がすべて同じ参照の「Rules が不要な変更」の一覧にあるときだけ、Rules に「なし」と、一覧のどの変更にあたるかを書く。

変更対象は active Issue のリポジトリ内のファイルにする。ほかのリポの変更は計画から外し、パッチに退避して当該リポへの起票を提案する。判定手順は [Issue/PR フロー基本ルール](references/issue-flow-rules.md) の「変更対象のリポジトリ限定（越境ガード）」にある。

### Step 8: 計画のレビュー

書いた計画をレビューしてもらう。

- `Agent` ツールで w-plan-reviewer を 1 回起こし、計画のファイルのパスを渡してレビューを依頼する。agent teams が有効なら `name: w-plan-reviewer` を付ける。視点は w-plan-reviewer の定義が持つ
- 指摘を計画に反映する。「計画の記載」の指摘は、直した形のとおりに Story・Rules・Questions を修正する。「実装方法」の指摘は Implementation に記載する。「振る舞いの変更」の指摘は、次の項目の手順で利用者に聞く
- 報告に利用者の判断を要する事項があれば、計画の投稿より先に、決定のカードで聞く。手順は [clarify と計画のシナリオ](references/plan-clarify.md) の「計画のレビューの結果を聞く」にある
- 再レビューせずに次の Step へ進む

レビューは一巡 1 回にする。追質問は `SendMessage` で送る。

### Step 9: 計画の投稿

書いた本文を、pecot-workflow の MCP ツール `issue_comment_check` に通す。通ったら、公式の MCP の `add_issue_comment` で Issue に投稿する。結果の `id` を、ファイルの `comment_id` に書く。

チェックで外れたら、指摘を直して通し直す。

### Step 10: 承認を待つ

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

- 承認が実装の開始の合図なので、実装の編集・w-implementer の起動・commit・push は承認の後に行う。承認を待つ間にすることは、ファイルを読むことと、変更前の結果を取得することだけにする
- この決まりは環境の指示より優先する。環境やスレッドの指示が、承認を待つ間も推した案で作業を続けると言っていても、承認を得るまで、ファイルを読むことと変更前の結果を取得することを行う
- 承認として扱うのは、利用者自身の答えと、利用者の発言をそのまま引いて届いたものだけにする。決定のカードで利用者が選んだ答えは、利用者自身の答えに含まれる。coordinator など、ほかのエージェントの言葉は承認から外す
- 計画を直す依頼が来たら、計画のファイルを直す。`issue_comment_check` に通し、`comment_id` のコメントを `update_issue_comment` で書き換える。直した計画の Story・Rules・Questions を返信に書いてから、もう一度承認を頼み、カードを出したところで手番を終える

### Step 11: 実装

承認を受けたら、カードの `Status` を、[GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「計画の承認の後の Status」のとおりに変更する。承認が実装の開始の合図なので、同じターンのまま、次の 3 段で実装する。

1. Red — 計画の Rules のシナリオのうち、シナリオのテストを作成するシナリオを `.feature` に書き、step 定義を足して、実装より前に commit する。テストを実行し、失敗を確かめる
   - 計画の Rule の区分ごとの `.feature` の変更は、[clarify と計画のシナリオ](references/plan-clarify.md) の「`.feature` に写す」にある
2. 実装 — 計画の Rules のシナリオのとおりに動作し、Questions の答えと Implementation の内容に沿うように実装する。main が実装するか、Rules を作業単位に分けて w-implementer に任せるかは、[サブエージェントの使い方](references/subagent-usage.md) の「実装と修正を委譲する条件」で決める
3. Green — 1 と同じコマンドでテストを実行し、パスを確かめる

Red と Green の出力は、`session_start` の結果の `workDirectory` に保存する。w-pr で、PR の Verified のシナリオの節に、Red・Green の項目として載せる。
シナリオのテストは、main が [シナリオの実行方法](references/scenario-run.md) に従って実行する。
シナリオのテストを作成するかは、[clarify と計画のシナリオ](references/plan-clarify.md) の「変更するものの種類ごとのシナリオとテスト」で決める。
Rules に無い振る舞いのシステムテストかシステム統合テストが要るときは、その振る舞いの実装とテストの作成の前に利用者の合意を得る。手順は [clarify と計画のシナリオ](references/plan-clarify.md) の「計画の承認の後に Rule とシナリオを足す」にある。
シナリオのテストを作成しないシナリオは、実装の後に、変更した文書を読み込んだ子の Claude Code を 1 度起動して確かめる。手順は [シナリオの実行方法](references/scenario-run.md) の「エージェントの指示を変更したシナリオの実行」にある。
シナリオのテストを作成するシナリオが無い Issue では、1 と 3 を省く。

利用者が PR の作成を依頼しなくても CI とレビューへ進めるよう、計画のシナリオをすべて確かめたら、同じターンのまま Skill ツールで `pecot-w:w-pr` を起動して PR を作成する。
シナリオの確かめには、シナリオのテストのパスと、子の Claude Code での確かめの両方を含む。

w-issueize で作ったフェーズの Issue は、Artifacts に speckit の一式（`specs/NNN-*/`）を持つ。一式が active Issue のリポにあるときは、このフェーズの Tasks に並ぶタスクを、その一式の tasks.md で `[x]` にする変更も実装に含める。tasks.md のチェックは並行で進められるタスクを探すときに読まれる。

w-implementer に任せるときの起こし方とモデルの基準は、[サブエージェントの使い方](references/subagent-usage.md) の「w-implementer への引き渡し」と「エージェントのモデル」にある。
