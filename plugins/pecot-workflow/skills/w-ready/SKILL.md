---
name: w-ready
description: |
  EpicまたはTrackerのサブタスクを1件作成し、前提に応じてReadyかBlockedに配置します。
  Use when the user wants to create a single subtask Issue under an existing Epic or Tracker, with its prerequisites (placed in Ready, or in Blocked while a prerequisite is pending). Planning-only — no code, no branches. Picked up later with w-active.
  Do NOT use for batch creation (use w-issueize), Epics (use w-backlog), or immediate implementation (use w-quick).
when_to_use: "Epic または Tracker の次のサブタスクを 1 件作りたい、前提を付けてボードに積みたい"
---

# サブタスク Issue の作成

**対象Epic・Trackerを特定→ボードを確認する→次のサブタスクをAIが計画する→サブタスクIssueを1件作成→完了報告。**

Epic または Tracker の次のサブタスクを 1 件登録するとき、このスキルを使う。Issue を作って `Ready` か `Blocked` に置いたら終わる。

## 手順

Epic の AS-IS・TO-BE・GAP と現状のコンテキストをもとに、次のサブタスク 1 件を計画し、Epic 配下の Issue として登録する。
先に終える Issue があれば前提（`blocked_by`）に書く。前提が済んでいなければ `Blocked`、そのほかは `Ready` に置く。Issue を置く列は `issue_check` が確かめる。
親が Tracker（security alert など）のときは、GAP の代わりに一覧の行から 1 件を選んで計画する。実装は `/pecot-w:w-active` で行う。
利用者に聞く・承認を頼む手順は決定のカードで聞く。出し方は [利用者に聞く](references/ask-user.md) のとおりにする。

### Step 1: 対象Epic・Trackerを特定

ユーザーの指示から対象Epicまたは Tracker を特定する。

#### Epic・Tracker の特定方法

1. ユーザーが明示的にEpic番号を指定している場合はその値を使用
2. ユーザーがEpicタイトルを指定している場合はボードから検索
3. 不明な場合は、Backlog 内の Epic と Tracker の一覧を返信へ書き、決定のカードで選んでもらう。候補が 4 つを超えうるので、「候補が 4 つを超えるとき」の決まりで、推奨の 3 つと「ほかを言葉で答える」を選択肢にする

2・3 では、[ボードのカードを読む](references/board-cards.md) のとおりにボードのカードを読む。
2 は、列を問わず Epic・Tracker のカードから題で探す。3 は、`pecot-status` が `Backlog` のカードから探す。読んだカードは Step 2 でも使う。

#### 本文と sub-issue の読み取り

公式の MCP の `issue_read`（`get`・`get_sub_issues`）で、Epic・Tracker の本文と sub-issue を読む。

### Step 2: ボードを確認する

二重登録を避けるため、対象の Epic・Tracker の配下に、Pending・Blocked・Ready・Active・In Review のサブタスクが無いかを、ボードのカードの列で確かめる。

1. [ボードのカードを読む](references/board-cards.md) のとおりに、ボードの欄とカードを読む。Step 1 で読んだときは、そのカードを使う
2. Step 1 で読んだ sub-issue の `owner/repo` と番号を、カードの `content.repository`・`content.number` と照らす。各サブタスクの列は、そのカードの `pecot-status` の値で確かめる

依頼に書かれた内容と同じサブタスクがあれば、その番号・題・列を返信に書き、起票の内容を作らずに、別のサブタスクを計画するかを決定のカードで聞く。

### Step 3: 次のサブタスクをAIが計画する

親が Tracker のときは GAP が無い。本文の一覧の行から1件を選び、その alert を直す作業を計画する。

Epic の GAP（AS-IS と TO-BE の状態差）と現状コンテキストをもとに、AIが次に着手すべき1件を計画する。

次の順に計画する。

1. Epic の AS-IS・TO-BE・GAP を読み取り、「次にやるべきこと」をAIが判断する。Step 2 で列を確かめたサブタスクがまだ扱っていない項目から選ぶ
2. サブタスク1件分のタイトル・概要・ゴールを具体的に策定する
3. 前提を決める。Epic の開いたサブタスクとほかの Issue から、このサブタスクより先に終える Issue を選ぶ

依頼と Epic から、サブタスクで扱う内容を読み取れないときは、題と本文を書く前に、決定のカードで詳細を聞く。
策定した題と概要が、Step 2 で列を確かめたサブタスクと重なるときは、Step 2 と同じく番号・題・列を返信に書き、決定のカードで聞く。

#### 前提の書き方

前提は `blocked_by` に書く。1 つの前提が 1 要素で、`issue` に `owner/repo/N` を書く。
種類は [Issue/PR フロー基本ルール](references/issue-flow-rules.md) の「前提（`blocked_by`）と種類」で決める。

| 種類 | 条件 | 書き方 |
|---|---|---|
| スタック可 | 前提の変更を手元のブランチか共有のテスト環境で動かして、実装と確認ができる | `wait` を書かない |
| スタック不可 | 前提の変更が開発ブランチに入っていないと、手元のブランチと共有のテスト環境のどちらでも、実装か確認ができない | `wait: merge` と、マージを待つ理由の 1 文の `reason` |

- 前提が無ければ、`blocked_by` は `[]` のままにする
- 前提か種類を決められないときは、候補の Issue と、前提や種類に迷う理由を返信に書き、決定のカードで聞く
- 新しいサブタスクを既存の Issue の前提にしたいときは、サブタスクを作った後で付ける。付け方は [GitHub に公式の MCP で書く](references/github-write.md) の「前提を付け外しする」

#### タイトルの番号

タイトルの番号（`[Task] #353-03: タスク名`）は、Epic の sub-issue の題で使っていない番号のうち、最大の次を 2 桁で書く。

### Step 4: サブタスクIssueを1件作成

作成先のリポを決め、タイプ別のテンプレートを埋めて `issue_check` に通し、起票する内容を利用者と確かめてから Issue を作る。

#### 作成先のリポジトリ

- サブタスクの `owner`・`repo` に、実装するリポを書く。Epic が `aggregation_repo` にあっても、サブタスクは実装するリポに作る（明示的に例外の指示があるときは、その指示のリポ）
- 判断材料: Epic タイトル / 本文の「対象リポ」記述、または親 Epic を読んだ上で、決定のカードで聞く
- 詳細: [Issue/PR フロー基本ルール](references/issue-flow-rules.md)

#### テンプレートの記入

pecot-workflow の MCP サーバの resource を読み、テンプレートのファイルを作る。resource はタイプに応じて次から選ぶ。

- 機能追加・改善: `pecot-template://issue/task`
- バグ修正: `pecot-template://issue/bug`

利用者が依頼か、`CLAUDE.md` や `.claude/rules/` の決まりで GitHub のテンプレートの使用を指定したときは、[利用者の Issue のテンプレート](references/user-templates.md) のとおりに本文を作成する。frontmatter の値は、上のテンプレートのファイルに設定する。

できたファイルを編集する。GitHub のテンプレートを使わないときの本文はテンプレート冒頭コメントの `読者:` に照らして載せる情報を選び、`書き方:` の規約に従う。
`title`（必須）・`owner`・`repo`（必須。上の実装するリポ）を設定する。`parent_owner`・`parent_repo`・`parent_issue_number`（必須。親 Epic）を設定し、Step 3 の前提を `blocked_by` に書く。詳細は [Issue/PR フロー基本ルール](references/issue-flow-rules.md)。

利用者が依頼か、`CLAUDE.md` や `.claude/rules/` の決まりで分類（`pecot-lane`）の値を指定したときだけ、`project_fields` に書く。どちらにも無ければ `project_fields` を空のままにする。

#### 確認と作成

[GitHub に公式の MCP で書く](references/github-write.md) の「Issue を作る」の順で、要るものを読み、pecot-workflow の MCP ツール `issue_check` に通す。
公式の MCP のつなぎ方は [GitHub に公式の MCP で書く](references/github-write.md) の「公式の MCP をつなぐ」にある。
前提が Step 3 で決めたものと食い違えば、直してもう一度通す。

利用者が内容を確かめてから起票を選べるよう、決定のカードを出す前に、通した題と本文の全文を、前提・Issue を置く列と一緒に返信へ書く。カードに載るのは問いと選択肢だけなので、題と本文は返信で示す。
続けて、この内容で起票してよいかを決定のカードで聞き、手番を終える。直しを頼まれたら、直して `issue_check` に通し、もう一度聞く。
Claude が題と本文を示した決定のカードで起票を提案し、利用者がそのカードで起票を選んだときは、カードに示した題と本文を `issue_check` に通し、通ればそのまま作る。通すために題か本文を直したときは、直した全文を返信へ書き、もう一度聞く。

起票を選ばれたら、公式の MCP の `issue_write` で作り、`issue_dependency_write` で前提を、`projects_write` でボードの欄を書く。

利用者がスレッドの一覧で作業を見分けられるよう、起票の直後に、スレッドの名前を `#<起票した Issue の番号> <スレッドの作業の目的>` に変更する。例: `#123 検索の絞り込みを追加する Issue を起票する`
変更には、スレッドのツール `rename_thread` を使う。
スレッドからは変更できないというエラーが返ったら、変更後の名前を `message_coordinator` で coordinator に送り、変更を依頼する。
ほかの Issue の作業をしているスレッドで起票したときは、作業中の Issue を見分けられるよう、今の名前のままにする。

### Step 5: 完了報告

作成したIssue番号・タイトルと、タスクで何を実現するかを1段落で報告する。あわせて、Issue を置いた列を伝える。
Issue をボードに足せなかったとき、または列を書けなかったときは、そのことと、公式のツールが返した理由を伝える。

- Issue を `Ready` に置いたとき: 実装を始めるには `/pecot-w:w-active` を使うよう案内する
- Issue を `Blocked` に置いたとき: 待つ前提の Issue と種類を伝える。スタック可の前提は PR が出たとき、スタック不可の前提はマージされたときに、`Ready` に移る
