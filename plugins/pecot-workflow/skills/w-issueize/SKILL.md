---
name: w-issueize
description: |
  実装計画の各フェーズをIssueに一括登録します。
  Use when the user has a plan file (e.g. speckit's tasks.md) and wants each phase converted into GitHub Issues in bulk under a parent Epic, placed in Ready or Blocked by their prerequisites.
  Do NOT use for a single subtask (use w-ready), plan creation (use speckit.tasks), or starting implementation (use w-active).
when_to_use: "tasks.md の各フェーズを Issue にまとめて登録したい、実装計画を一括で Issue 化したい"
---

# サブタスク Issue の一括作成

**対象Epicと実装計画ファイルを特定する→フェーズ構造と前提を把握する→各フェーズをIssueとして作成する→完了報告。**

実装計画ファイル（tasks.md など）の各フェーズを、親Epic配下のサブタスクIssueとして一括登録するときに使い、Issue を作ったら終わる。実装は `/pecot-w:w-active` で1件ずつ行う。

## 手順

利用者に聞く・承認を頼む手順は決定のカードで聞く。出し方は [利用者に聞く](references/ask-user.md) のとおりにする。

### Step 1: 対象Epicと実装計画ファイルを特定する

ユーザーの指示から親Epic番号と実装計画ファイル（例: `specs/NNN-*/tasks.md`）のパスを特定する。不明な場合は、候補を返信に書き、決定のカードで聞く。

このとき、次の変数を確定する。確定した値は後続 Step で Artifacts セクションに転記する。

- `SPECKIT_DIR`: speckit 一式が置かれているディレクトリ（例: `specs/263-plan-mode-reminder/`）。一式が aist-roadmap など外部リポにある場合は `owner/repo:specs/NNN-*/` 形式で表す。
- `TASKS_PATH`: 受け取った tasks.md の実パス

公式の MCP の `issue_read`（`get`・`get_sub_issues`）で、親 Epic と sub-issue を読む。

### Step 2: フェーズ構造と前提を把握する

tasks.md を読み取り、Phase 1, Phase 2 ... の区切り・各フェーズのタイトル／目的／Tasks／Checkpoint／Independent Test を抽出する。同じディレクトリに plan.md や data-model.md などの補足ドキュメントがあれば、文脈としてそれらも読む。

フェーズの前提は tasks.md の `### Phase Dependencies` の 4 列の表（Phase・前提・種類・理由）から読む。1 行がフェーズと前提の 1 組。`[P]` はタスク単位の印なので、読み飛ばす。
見出しの行と区切りの行だけの表は、「前提が無い」と読む。
前提にするのは、フェーズ全体の着手を止める依存だけ。tasks.md のタスクに付いた依存の注記は、タスクの行ごと Tasks に写る。

4 列の表が無い tasks.md は、[tasks.md の前提の読み方と写し方](references/phase-dependencies.md) の「4 列の表が無い tasks.md」のとおりに扱う。

Issue 化済みのフェーズは同じ親Epicの既存サブタスクの本文の Tasks（T 番号）を tasks.md の各フェーズと比べて見分ける（参照は、Issue 化済みの見分けだけに使う）。フェーズの Tasks が既存サブタスクの Tasks に写っていれば、そのフェーズは済とする。済のフェーズは、ユーザーが対象に含めるよう求めない限り、対象から外す。全フェーズが済のときは、Issue 化せずにその旨を報告して終える。
済のフェーズを前提にするときは、その既存サブタスクを `owner/repo/N` で指す。
Issue 化する範囲は、依頼の文で指定されたフェーズとする。指定が無いときは、済でないすべてのフェーズとする。
範囲のフェーズが、範囲の外のまだ Issue の無いフェーズを前提にするときは、前提のフェーズも範囲に加える。加えたフェーズは、次の表と一緒に返信で伝える。

抽出したフェーズ一覧を、次の列の表にして返信に示す。表を示したら、決定のカードで聞かずに Step 3 へ進む。

| 列 | 内容 |
|---|---|
| Phase | tasks.md のフェーズ番号 |
| タイトル案 | Issue のタイトル |
| 済 | 既存サブタスクの Tasks に写っているフェーズに「済」と書く。未なら空 |
| 前提条件 | 着手を止める前提のフェーズと、種類（スタック可・スタック不可） |
| 一部だけの依存 | 一部のタスクだけが待つ依存 |

通し番号は CLI が振る。タイトル案は番号を除いて書く。

### Step 3: 各フェーズをIssueとして作成する

pecot-workflow の MCP サーバの resource `pecot-template://issue/task-implement` を読み、テンプレートのファイルをフェーズの数だけ作る。
ファイル名は `phase1.md`、`phase2.md` … とする。拡張子を除いた名前がそのファイルのキーになる。

`owner`・`repo` には、実装コードを置くリポを書く（w-ready と同じルール）。親 Epic が `aggregation_repo` にあっても、サブタスクは実装コードを置くリポに作る（明示的な例外の指示があるときは、その指示のリポ）。詳細: [Issue/PR フロー基本ルール](references/issue-flow-rules.md)

利用者が依頼か、`CLAUDE.md` や `.claude/rules/` の決まりで GitHub のテンプレートの使用を指定したときは、本文を [利用者の Issue のテンプレート](references/user-templates.md) のとおりに作成する。frontmatter の値は、できた各ファイルに設定する。

できた各ファイルを編集する。GitHub のテンプレートを使わないときは、セクション構造（見出し）を保ち、テンプレート冒頭コメントの `読者:`・`書き方:` に従って埋める。spec/plan の本文は Artifacts のリンクで読者に届ける。
`title`・`owner`・`repo`・`parent_owner`・`parent_repo`・`parent_issue_number` を設定し、Step 2 の前提を `blocked_by` に写す。題の番号は Epic の sub-issue の題で使っていない番号を、フェーズの順に振る。
`project_fields` の `pecot-lane` は、利用者が依頼か、`CLAUDE.md` や `.claude/rules/` の決まりで分類の値を指定したときだけ書く。どちらにも無ければ空のままにし、尋ねもしない。

Step 2 の前提は、[tasks.md の前提の読み方と写し方](references/phase-dependencies.md) の「blocked_by への写し方」のとおりに `blocked_by` へ写す。

- 前後関係は `blocked_by` に書き、本文にはスタック不可の前提だけを末尾の `## Waits for merge` の節に挙げる。行は `- #N: 理由` の形で、書く行は `issue_check` が候補で返す

投稿時の検証で一括投稿が止まらないよう、tasks.md にある絵文字（`🎯 MVP` 等）を除いて Issue ファイルに写す。

本文に Artifacts セクションがあれば、プレースホルダ `<owner/repo>:specs/<NNN-feature>/` を実パスに置き換える。実パスは Step 1 で確定した `SPECKIT_DIR` を使う。
置き換えの例は、[tasks.md の前提の読み方と写し方](references/phase-dependencies.md) の「Artifacts の置き換えの例」にある。

全フェーズ分のファイルを Phase の順に並べる。前提が後ろのフェーズを指すときは、前提にされるフェーズのファイルを先にする。

投稿の前に、pecot-workflow の MCP ツール `issue_check` に、全フェーズを 1 回で通し、番号・前提・Issue を置く列・進め方を確かめる。各フェーズの `key` はファイルの名前の幹にする。
`issue_check` が問題を返したときは、ファイルを直して、もう一度 `issue_check` で確かめる。

投稿の手順は [GitHub に公式の MCP で書く](references/github-write.md) の「Issue を作る」のとおり。公式の MCP のつなぎ方は [GitHub に公式の MCP で書く](references/github-write.md) の「公式の MCP をつなぐ」にある。
フェーズの順に 1 件ずつ、公式の MCP の `issue_write`・`issue_dependency_write`・`projects_write` で書く。書いた Issue の番号で、後のフェーズの `{{issue:<key>}}` と `blocked_by` の key を置き換える。

Issue を書く途中で公式のツールが失敗したときは、次のとおりにする。

- 作った Issue は重複を避けるため、そのまま残す
- 失敗した書き込み（前提・ボードの欄など）だけを、理由とともに利用者に示し、残りのフェーズを続けるかを決定のカードで聞く

### Step 4: 完了報告

作成した Phase と Issue 番号を表形式でユーザーに報告する。表には進め方（`issue_check` の `plan`）を足す。あわせて、スタックできる並びと、最初に着手できる Issue を示す。最初に着手できる Issue は `Ready` に置かれた Issue とする。
警告があるときは、その文をそのままユーザーに伝える。実装開始は `/pecot-w:w-active` を使う旨を案内する。
