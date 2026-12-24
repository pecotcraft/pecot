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

speckit の一式のディレクトリ（例: `specs/263-plan-mode-reminder/`）も確かめる。Step 3 で Artifacts に書く。

公式の MCP の `issue_read`（`get`・`get_sub_issues`）で、親 Epic と sub-issue を読む。

### Step 2: フェーズ構造と前提を把握する

tasks.md から、フェーズごとの題・目的・Tasks・Checkpoint・Independent Test を読む。同じディレクトリの plan.md や data-model.md などの補足の文書も読む。

#### 前提

`### Phase Dependencies` の 4 列の表（Phase・前提・種類・理由）から読む。1 行がフェーズと前提の 1 組で、行の無い表は「前提が無い」と読む。タスクの `[P]` と依存の注記は、フェーズの前提にしない。
4 列の表が無いときは、[tasks.md の前提の読み方と写し方](references/phase-dependencies.md) の「4 列の表が無い tasks.md」のとおりに扱う。

#### 対象のフェーズ

- 既存のサブタスクの本文の Tasks（T 番号）に、フェーズの Tasks が写っていれば、そのフェーズを「済」とする
- 対象は、依頼で指定されたフェーズにする。指定が無ければ、済でないすべてのフェーズにする。すべて済なら、その旨を報告して終える
- 対象のフェーズが、Issue の無い対象外のフェーズを前提にするときは、前提のフェーズも対象に加え、次の表と一緒に伝える
- 済のフェーズを前提にするときは、既存のサブタスクを `owner/repo/N` で指す

抽出したフェーズ一覧を、次の列の表にして返信に示す。表を示したら、決定のカードで聞かずに Step 3 へ進む。

| 列 | 内容 |
|---|---|
| Phase | tasks.md のフェーズ番号 |
| タイトル案 | Issue のタイトル。番号は書かない |
| 済 | 既存サブタスクの Tasks に写っているフェーズに「済」と書く。未なら空 |
| 前提条件 | 着手を止める前提のフェーズと、種類（スタック可・スタック不可） |
| 一部だけの依存 | 一部のタスクだけが待つ依存 |

### Step 3: 各フェーズをIssueとして作成する

1. pecot-workflow の MCP サーバの resource `pecot-template://issue/task-implement` を読み、フェーズごとにファイルを作る。名前は `phase1.md`、`phase2.md` … にする。拡張子を除いた名前が、そのファイルのキーになる
2. テンプレート冒頭コメントの `読者:`・`書き方:` に従って本文を書く
   - 投稿時の検証で止まらないよう、tasks.md にある絵文字を除いて写す
   - Artifacts の `<owner/repo>:specs/<NNN-feature>/` は、Step 1 で確かめたディレクトリに置き換える。例は [tasks.md の前提の読み方と写し方](references/phase-dependencies.md) の「Artifacts の置き換えの例」にある
3. frontmatter を書く。作成先のリポ・題の番号・前提の種類は [Issue/PR フロー基本ルール](references/issue-flow-rules.md)、Step 2 の前提の写し方は [tasks.md の前提の読み方と写し方](references/phase-dependencies.md) の「blocked_by への写し方」のとおりにする
4. pecot-workflow の MCP ツール `issue_check` に、全フェーズを 1 回で通す。並びは Phase の順にし、前提にされるフェーズを先にする
5. [GitHub に公式の MCP で書く](references/github-write.md) の「Issue を作る」の手順で、1 件ずつ書く。書いた Issue の番号で、後のフェーズの `{{issue:<key>}}` と `blocked_by` の key を置き換える

利用者が依頼か、`CLAUDE.md` や `.claude/rules/` の決まりで指定したときだけ、次のとおりにする。

- GitHub のテンプレートの使用: 本文を [利用者の Issue のテンプレート](references/user-templates.md) のとおりに作成する
- 分類（`pecot-lane`）の値: `project_fields` に書く。指定が無くても尋ねない

書く途中で公式のツールが失敗したら、作った Issue はそのまま残す。失敗した書き込みと理由を利用者に示し、残りのフェーズを続けるかを決定のカードで聞く。

### Step 4: 完了報告

作成したフェーズ・Issue の番号・進め方（`issue_check` の `plan`）を表で報告する。スタックできる並びと、最初に着手できる `Ready` の Issue も示す。
警告があれば、その文をそのまま伝える。実装を始めるには `/pecot-w:w-active` を使うよう案内する。
