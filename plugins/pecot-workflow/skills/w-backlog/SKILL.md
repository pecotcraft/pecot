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

利用者に聞く・承認を頼む手順は決定のカードで聞く。出し方は [利用者に聞く](references/ask-user.md) のとおりにする。

### Step 1: ボードを確認する

pecot-workflow の MCP ツール `issue_judge` を使って、ボードの状態を確かめる。

| ステータス | 意味 |
|-----------|------|
| Active | 別ワークツリーで作業中 |
| Ready | 今、着手できるタスク |
| Blocked | 前提を待っているタスク（pecot が置く。ボードに無ければ、[GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「ボードのフィールドを追加・修正する」の手順で足す） |
| Pending | 人が後回しにした（Epic／タスク） |
| Backlog | Epic置き場 |

### Step 2: 既存Epicを確認

Backlog内に類似のEpicがないか確認する。

- 類似Epicがある場合は、統合や調整を提案する
- 重複する Epic を作らないよう、Backlog を確かめてから Step 3 へ進む

### Step 3: Epic の範囲を確かめる

利用者の依頼から、Epic の目的と、利用者にとっての変化を読み取る。依頼の名詞ごとに、指すもの（誰の何か）の候補を挙げる。依頼に無い範囲が Epic に入らないよう、次のときは題と本文を書く前に決定のカードで範囲を利用者に聞く。

- 依頼から目的を読み取れない
- 名詞の指すものの候補が 2 つ以上ある（例: 「設定」が、製品の既定の値か、利用者が記入した値か）

範囲はこの Step で決め、Step 6 では決めた範囲で書いた題と本文を確かめる。目的を果たす方法・対象の絞り込みなどの細部は、Epic の分解（`/pecot-w:w-breakdown`）で決める。

### Step 4: 集約リポジトリの確認

Epic の作成先を決めるため、pecot-workflow の MCP ツール `project_get` を使って、集約リポジトリ（`aggregation_repo`）の設定を確かめる。

- **設定済み** → Step 5 へ進む
- **未設定** → 決定のカードで次の 2 つから選んでもらい、答えで分岐する

| 選択肢の名前 | 動作 |
|---|---|
| 先に設定する | [設定ファイルへの設定の追加](references/config-edit.md) に従って集約リポジトリを聞き、設定ファイルに追加してから Step 5 へ進む |
| 個別のリポジトリに作る | 分散運用で Step 5 へ進む。作成時は `owner`・`repo` が必須 |

既存 Epic の移送を避けるため、「先に設定する」を推奨にする。

### Step 5: Epic の題と本文を書く

1. pecot-workflow の MCP サーバの resource `pecot-template://issue/epic` を読み、Epic のテンプレートのファイルを作る
2. できたファイルを編集する
   - YAMLフロントマターを設定する
   - Issue本文を記述する（テンプレート冒頭コメントの `読者:`・`書き方:` に従う）
   - 利用者が依頼か、`CLAUDE.md` や `.claude/rules/` の決まりで GitHub のテンプレートの使用を指定したときは、本文を [利用者の Issue のテンプレート](references/user-templates.md) のとおりに作成する
3. pecot-workflow の MCP ツール `issue_check` に通す

GitHub のテンプレートを使わないときは、ツールが出力したファイルのセクション構造を保って本文を埋める。テンプレート冒頭コメントの `読者:`（Epic を分解する人）の判断に使う情報だけを書く。

#### YAML フロントマターの設定

`title`（必須）を、`[Epic]` で始めて設定する。

利用者が依頼か、`CLAUDE.md` や `.claude/rules/` の決まりで分類（`pecot-lane`）の値を指定したときだけ、`project_fields` に書く。どちらにも無ければ空のままにする。

#### 作成先のリポジトリ

- 集約リポジトリ設定済 → `owner`・`repo` に、pecot-workflow の MCP ツール `project_get`（`key: aggregation_repo`）の集約リポジトリを書く
- 集約リポジトリ未設定（Step 4 で「個別のリポジトリに作る」を選んだ）→ `owner`・`repo` に、作るリポを書く
- ユーザーが実装リポ名を挙げても、まず Epic を集約リポジトリに作る案を示す。Epic を集約リポジトリ以外に作る例外のときだけ、そのリポを書く（`issue_check` は警告を出しつつ通す）
- 題とカードの列は、[Issue/PR フロー基本ルール](references/issue-flow-rules.md) のとおりにする

### Step 6: 起票する内容を確かめる

1. Step 5 で書いた題と本文の全文を、スレッドに投稿して利用者に示す。ファイルと `issue_check` に渡した文は、利用者には見えない
2. 投稿した題と本文で起票してよいかを、決定のカードで利用者に聞く

| 選択肢の名前 | 動作 |
|---|---|
| 起票する | 聞き直さずに Step 7 へ進み、示した題と本文で起票する |
| 修正を依頼する | 利用者がスレッドに書いた修正の内容を題と本文に反映し、この Step をやり直す |

### Step 7: Epic Issueを作成

公式の MCP の `issue_write` で作り、`projects_write` でボードに足して欄を書く。手順は [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「Issue を作る」。
公式の MCP のつなぎ方は [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「公式の MCP をつなぐ」にある

利用者がスレッドの一覧で作業を見分けられるよう、起票の直後に、スレッドの名前を `#<起票した Epic の番号> <スレッドの作業の目的>` に変更する。例: `#123 検索の絞り込みの Epic を起票する`
変更には、スレッドのツール `rename_thread` を使う。
スレッドからは変更できないというエラーが返ったら、変更後の名前を `message_coordinator` で coordinator に送り、変更を依頼する。
ほかの Issue の作業をしているスレッドで起票したときは、作業中の Issue を見分けられるよう、今の名前のままにする。

### Step 8: 完了報告

ユーザーに以下を報告する。

- 作成したEpic Issue番号・タイトル
- Epic概要（何を実現するか）
- 次のステップの案内: このEpicからタスクを切り出すには `/pecot-w:w-ready` を使う
