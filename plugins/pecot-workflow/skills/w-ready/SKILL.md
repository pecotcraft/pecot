---
name: w-ready
description: |
  依頼された作業の Issue を1件作成し、前提に応じてReadyかBlockedに配置します。「直して」「作って」という依頼では、続けて作業を始めます。
  Use when the user asks for work that has no Issue yet ("fix this", "build that", small or large), or asks to file one task or bug Issue, including the next subtask of an Epic or Tracker. Decides the parent Epic or Tracker by itself, files the Issue with its prerequisites, and for a request to do the work continues with w-active up to the plan approval.
  Do NOT use for batch creation from a plan (use w-issueize), Epics (use w-backlog), or work that already has an Issue (use w-active).
when_to_use: "Issue の無い作業を頼みたい、バグを直して、機能を作って、Issue を起票して、Epic の次のサブタスクを作りたい"
---

# 作業の Issue の作成

**親の Epic・Tracker を決める→ボードを確認する→起票する作業を計画する→Issue を1件作成→完了報告か作業の開始。**

Issue の無い作業を依頼されたときと、Issue の起票を依頼されたときに使う。Issue を作って `Ready` か `Blocked` に置き、依頼の言葉に合わせて、起票で終わるか、w-active で作業を始める。

## 手順

依頼の言葉で、どこまで進むかを決める。作業の大小では変えない。

| 依頼 | 例 | 進む範囲 |
|---|---|---|
| 起票の依頼 | 「起票して」「Issue を作って」「次のサブタスクを作って」 | 起票の内容を利用者が確かめてから Issue を作り、終わる |
| 作業の依頼 | 「直して」「作って」「追加して」 | 確かめずに Issue を作り、続けて w-active で計画の承認の依頼まで進む |

利用者に聞く・承認を頼む手順は決定のカードで聞く。出し方は [利用者に聞く](references/ask-user.md) のとおりにする。

### Step 1: 親の Epic・Tracker を決める

依頼に Epic・Tracker の番号があれば、それを親にする。ほかのときは、[ボードのカードを読む](references/board-cards.md) のとおりに読んだカードから、次の順で決める。

1. 依頼に Epic・Tracker の題があれば、列を問わず、題の合うカードを親にする
2. 指定が無ければ、開いた Epic・Tracker のうち、依頼の作業に関わりそうなものの本文を読む。依頼の作業を目的に含むものがあれば親にし、無ければ親の無い Issue にする

2 の判断は Claude が行い、利用者には Step 4 か Step 5 で、判断の結果と理由を伝える。依頼が「次のサブタスク」のように、親の Epic から作業を選ぶもので、どの Epic かを読み取れないときだけ、決定のカードで聞く。

親があれば、公式の MCP の `issue_read`（`get`・`get_sub_issues`）で、親の本文と sub-issue を読む。

### Step 2: ボードを確認する

二重登録を避けるため、依頼と同じ内容の Issue が、Pending・Blocked・Ready・Active・In Review の列に無いかを確かめる。親があれば親の sub-issue を、無ければボードのカードを見る。
カードは [ボードのカードを読む](references/board-cards.md) のとおりに読む。Step 1 で読んだときは、そのカードを使う。sub-issue は、カードの `content.repository`・`content.number` と照らし、`pecot-status` の値で列を確かめる。

同じ内容の Issue があれば、起票の内容を作らずに、番号・題・列を返信に書き、どう進めるかを決定のカードで聞く。

### Step 3: 起票する作業を計画する

1. 起票する作業を 1 件決める
   - 依頼に作業の内容があれば、その作業にする
   - 次のサブタスクの依頼なら、Epic の GAP（AS-IS と TO-BE の状態差）のうち、Step 2 で確かめたサブタスクがまだ扱っていない項目から選ぶ。親が Tracker なら、本文の一覧の行から 1 件を選び、その alert を直す作業にする
2. 題・概要・ゴールを決める。題の形は [Issue/PR フロー基本ルール](references/issue-flow-rules.md) の「タイトルの番号」にある
3. 前提を決める。開いたサブタスクとほかの Issue から、この作業より先に終える Issue を選び、`blocked_by` に書く。種類と書き方は [Issue/PR フロー基本ルール](references/issue-flow-rules.md) の「前提（`blocked_by`）と種類」にある

次のときは、題と本文を書く前に、決定のカードで聞く。

- 依頼と親から、作業の内容を読み取れない
- 前提か種類を決められない。候補の Issue と、迷う理由を返信に書く

新しい Issue を既存の Issue の前提にしたいときは、Issue を作った後で、[GitHub に公式の MCP で書く](references/github-write.md) の「前提を付け外しする」の手順で付ける。

### Step 4: Issue を1件作成

#### 作成先のリポジトリ

`owner`・`repo` には、実装するリポを書く。依頼か親の本文にリポの指定が無ければ、作業ディレクトリの remote のリポにする。

#### テンプレートの記入

pecot-workflow の MCP サーバの resource を読み、テンプレートのファイルを作る。resource はタイプに応じて次から選ぶ。

- 機能追加・改善: `pecot-template://issue/task`
- バグ修正: `pecot-template://issue/bug`

利用者が依頼か、`CLAUDE.md` や `.claude/rules/` の決まりで GitHub のテンプレートの使用を指定したときは、[利用者の Issue のテンプレート](references/user-templates.md) のとおりに本文を作成する。frontmatter の値は、上のテンプレートのファイルに設定する。

できたファイルを編集する。GitHub のテンプレートを使わないときの本文は、テンプレート冒頭コメントの `読者:`・`書き方:` に従って埋める。
frontmatter には、`title`・`owner`・`repo`・`blocked_by` を設定する。親があれば、`parent_owner`・`parent_repo`・`parent_issue_number` も設定する。
利用者が依頼か、`CLAUDE.md` や `.claude/rules/` の決まりで分類（`pecot-lane`）の値を指定したときだけ、`project_fields` に書く。

#### 確認と作成

[GitHub に公式の MCP で書く](references/github-write.md) の「Issue を作る」の順で、要るものを読み、pecot-workflow の MCP ツール `issue_check` に通す。公式の MCP のつなぎ方は、同じページの「公式の MCP をつなぐ」にある。

- 作業の依頼では、通した内容でそのまま Issue を作る
- 起票の依頼では、利用者が内容を確かめてから Issue を作る
  1. 通した題と本文の全文を、親と判断の理由・前提・Issue を置く列と一緒に返信へ書く
  2. この内容で起票してよいかを決定のカードで聞き、手番を終える
  3. 起票を選ばれたら、示した題と本文を `issue_check` に通し、通ればそのまま作る。題か本文を直したときは、直した全文で 1 からやり直す

公式の MCP の `issue_write` で作り、`issue_dependency_write` で前提を、`projects_write` でボードの欄を書く。

利用者がスレッドの一覧で作業を見分けられるよう、起票の直後に、スレッドの名前を `#<起票した Issue の番号> <スレッドの作業の目的>` に変更する。例: `#123 検索の絞り込みを追加する Issue を起票する`
変更には、スレッドのツール `rename_thread` を使う。
スレッドからは変更できないというエラーが返ったら、変更後の名前を `message_coordinator` で coordinator に送り、変更を依頼する。
ほかの Issue の作業をしているスレッドで起票したときは、作業中の Issue を見分けられるよう、今の名前のままにする。

### Step 5: 完了報告か作業の開始

作成した Issue の番号・題・置いた列と、作業で何を実現するかを 1 段落で伝える。親を Claude が判断したときは、判断の結果と理由も添える。
Issue をボードに足せなかったとき、または列を書けなかったときは、そのことと、公式のツールが返した理由を伝える。

| 依頼 | 置いた列 | 続き |
|---|---|---|
| 作業の依頼 | `Ready` | 同じターンのまま、Skill ツールで `pecot-w:w-active` を、作成した Issue（`owner/repo#N`）を引数にして呼び、作業を始める |
| 起票の依頼 | `Ready` | 実装を始めるには `/pecot-w:w-active` を使うよう案内して終わる |
| どちらも | `Blocked` | 待つ前提の Issue と種類を伝えて終わる。スタック可の前提は PR が出たとき、スタック不可の前提はマージされたときに、`Ready` に移る |
