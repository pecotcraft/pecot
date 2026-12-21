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

このスキルは実装計画ファイル（tasks.md など）の各フェーズを、親Epic配下のサブタスクIssueとして一括登録するときに使う。Issue を作ったら終わる。実装は `/pecot-w:w-active` で1件ずつ行う。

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

4 列の表が無い tasks.md は、次のように扱う。

1. `Phase Dependencies`・`User Story Dependencies`・`Parallel Opportunities` の文から、フェーズの前提を読む
2. 種類はすべて「スタック可」とする
3. 読んだ結果を 4 列の表にして返信に示し、表が無かった旨を伝える
4. 後述のカードの答えで種類を変えるよう受けたら、その行を直す

Issue 化済みのフェーズは同じ親Epicの既存サブタスクの本文の Tasks（T 番号）を tasks.md の各フェーズと比べて見分ける（参照は、Issue 化済みの見分けだけに使う）。フェーズの Tasks が既存サブタスクの Tasks に写っていれば、そのフェーズは済とする。済のフェーズは、ユーザーが対象に含めるよう求めない限り、対象から外す。全フェーズが済のときは、Issue 化せずにその旨を報告して終える。
済のフェーズを前提にするときは、その既存サブタスクを `owner/repo/N` で指す。
範囲の外で、まだ Issue の無いフェーズを前提にする行は、`blocked_by` から外し、次の表と一緒に返信で伝える。そのフェーズを範囲へ入れるかは、次のカードで聞く。

抽出したフェーズ一覧を、次の列の表にして返信に示す。表を示したら、Issue化する範囲と前提の合意を、決定のカードで聞く。
選択肢は全フェーズ・一部だけ・前提を直すとする。一部だけ・前提を直すは、文を受ける選択肢にする。
一部だけ・前提を直すの答えを受けたら、表を直して示し直し、同じカードで聞き直す。示した範囲と前提のとおりでよいという答えを受けてから Step 3 に進む。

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

できた各ファイルを編集する。セクション構造（見出し）を保ち、テンプレート冒頭コメントの `読者:`・`書き方:` に従って埋める。spec/plan の本文は Artifacts のリンクで読者に届ける。
`title`・`owner`・`repo`・`parent_owner`・`parent_repo`・`parent_issue_number` を設定し、Step 2 の前提を `blocked_by` に写す。題の番号は Epic の sub-issue の題で使っていない番号を、フェーズの順に振る。
`project_fields` の `pecot-lane` は、利用者が依頼か、`CLAUDE.md` や `.claude/rules/` の決まりで分類の値を指定したときだけ書く。どちらにも無ければ空のままにし、尋ねもしない。

`blocked_by` の写し方は次のとおり。

| tasks.md の列 | `blocked_by` |
|---|---|
| `前提` のフェーズ | `issue`。そのフェーズのファイルのキー。Issue 化済みのフェーズは `owner/repo/N` |
| `種類` が「スタック可」 | `wait` を書かない |
| `種類` が「スタック不可」 | `wait: merge` と、`理由` のセルの文をそのまま写した `reason` |

前の版の w-breakdown が書いた tasks.md では、`種類` が「積める」「スタックできる」「マージを待つ」のことがある。「積める」と「スタックできる」は「スタック可」と、「マージを待つ」は「スタック不可」と同じに扱う。

`reason` は、表の `理由` と同じ文にする。文が 2 つあれば、2 つのまま写す。
文は変えず、`reason` を YAML の二重引用符の中に書くための置き換えだけをする。表の `\|` を `|` に戻してから、`\` を `\\`、`"` を `\"` にする。`reason` は 1 行で書く。

前提の表の Phase 5 の行が次のとき、phase5 のファイルの `blocked_by` はその下のとおりになる。

```markdown
| 5 | 3 | スタック可 | スキルに、CI を直す種類を足す |
| 5 | 4 | スタック不可 | action は、既定のブランチのプラグインを入れる。main に入るまで、確認ができない |
```

```yaml
blocked_by:
  - issue: phase3
  - issue: phase4
    wait: merge
    reason: "action は、既定のブランチのプラグインを入れる。main に入るまで、確認ができない"
```

- 前後関係は `blocked_by` に書き、本文にはスタック不可の前提だけを末尾の `## Waits for merge` の節に挙げる。行は `- #N: 理由` の形で、書く行は `issue_check` が候補で返す

投稿時の検証で一括投稿が止まらないよう、tasks.md にある絵文字（`🎯 MVP` 等）を除いて Issue ファイルに写す。

読者が spec と plan の場所をたどれるよう、Artifacts セクションのプレースホルダ `<owner/repo>:specs/<NNN-feature>/` を実パスに置き換える。実パスは Step 1 で確定した `SPECKIT_DIR` を使う。

before / after の例を示す。

```diff
 ## Artifacts

-`<owner/repo>:specs/<NNN-feature>/`
+`acme-labs/aist-roadmap:specs/263-plan-mode-reminder/`
```

全フェーズ分のファイルを Phase の順に並べる。前提が後ろのフェーズを指すときは、前提にされるフェーズのファイルを先にする。

投稿の前に、pecot-workflow の MCP ツール `issue_check` に、全フェーズを 1 回で通し、番号・前提・Issue を置く列・進め方を確かめる。各フェーズの `key` はファイルの名前の幹にする。
結果の番号・前提・進め方を表にし、Step 2 の前提の表と並べて返信に示す。スタックできる並びも示す。
前提の食い違いが無いかは、決定のカードで聞く。食い違いがあればファイルを直して、もう一度 `issue_check` で確かめる。
カードで合意を得てから投稿する。

投稿の手順は [GitHub に公式の MCP で書く](references/github-write.md) の「Issue を作る」のとおり。公式の MCP のつなぎ方は [GitHub に公式の MCP で書く](references/github-write.md) の「公式の MCP をつなぐ」にある。
フェーズの順に 1 件ずつ、公式の MCP の `issue_write`・`issue_dependency_write`・`projects_write` で書く。書いた Issue の番号で、後のフェーズの `{{issue:<key>}}` と `blocked_by` の key を置き換える。

Issue を書く途中で公式のツールが失敗したときは、次のとおりにする。

- 作った Issue は重複を避けるため、そのまま残す
- 失敗した書き込み（前提・ボードの欄など）だけを、理由とともに利用者に示し、残りのフェーズを続けるかを決定のカードで聞く

### Step 4: 完了報告

作成した Phase と Issue 番号を表形式でユーザーに報告する。表には進め方（`issue_check` の `plan`）を足す。あわせて、スタックできる並びと、最初に着手できる Issue を示す。最初に着手できる Issue は `Ready` に置かれた Issue とする。
警告があるときは、その文をそのままユーザーに伝える。実装開始は `/pecot-w:w-active` を使う旨を案内する。
