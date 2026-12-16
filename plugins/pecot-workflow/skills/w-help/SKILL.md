---
name: w-help
description: |
  pecot-workflow の MCP ツールやスキルの使い方に関するヘルプ・ガイド。
  Use when the user asks "how do I..." questions about pecot workflow, MCP tools, board status, skills, or needs troubleshooting help.
  Do NOT use when a more specific pecot skill fits the task (w-pr, w-active, w-quick, etc.).
when_to_use: "pecot の使い方が分からない、どのスキルを使えばよいか知りたい"
---

# pecot ヘルプ

**質問からページを選ぶ→ページを読む→質問に答える。**

pecot-workflow の MCP ツールとスキルの使い方で迷ったとき、何から始めればよいか分からないときに使う。読んだページから利用者の質問に答えたら終わる。

## 手順

### Step 1: 質問からページを選ぶ

利用者の質問を Step 2 の 2 つの表のどちらかの行に対応させる。スキルで済む質問は「スキルを探す」、仕組みや決まりの質問は「トピック別リファレンス」から選ぶ。

### Step 2: ページを読む

選んだ行のリンク先を読む。使うスキルが書かれた行は、そのスキルを使うよう利用者に伝える。

#### スキルを探す

| 目的 | 使用するスキル・ツール |
|-------------|-----------|
| 新規プロジェクトを始めたい | `/pecot-w:w-onboarding` |
| Epic（大きなタスク）を作成したい | `/pecot-w:w-backlog` |
| 小さなタスクを即座に開始したい | `/pecot-w:w-quick` |
| Ready のタスクに着手したい | `/pecot-w:w-active` |
| PR を作りたい | `/pecot-w:w-pr` |
| PR のレビュー指摘に対応したい | `/pecot-w:w-pr` |
| PR をマージしたい | GitHub の画面でマージする。`/pecot-w:w-pr` が待ち受けて後片付けまで済ませる |
| Epic をサブタスクに分解したい | `/pecot-w:w-breakdown` |
| 実装計画ファイルから Issue を一括登録したい | `/pecot-w:w-issueize` |
| Epic の次のサブタスクを 1 件作成したい | `/pecot-w:w-ready` |
| Issue の前提（blocked by）を追加・削除したい・種類を変更したい | MCP ツール `issue_dependency_check` の後に、公式の MCP の `issue_dependency_write`。[GitHub に公式の MCP と github-ops で書く](references/github-write.md) |
| Issue に指定できる機能（ボードのフィールド・Issue fields など）と指定できる値を調べたい | [Issue の機能を名前で指定する](references/issue-attributes.md) |
| Issue の機能の値を名前で変更したい・削除したい | MCP ツール `issue_check` の後に、公式の MCP の `issue_write`・`projects_write`。[Issue の機能を名前で指定する](references/issue-attributes.md) |
| 閉じた Issue を開き直したい | [Issue を開き直す](references/issue-reopen.md) |
| スタック PR を再スタックしたい | `/pecot-w:w-pr`、または MCP ツール `pr_restack` |
| リポジトリをプロジェクトに追加したい | `/pecot-w:w-onboarding`（足すリポで実行する） |

#### トピック別リファレンス

| 知りたいこと | 参照先 |
|-------------|--------|
| MCP ツールの一覧と入力 | [ツール一覧](references/commands.md) |
| GitHub への書き込み（Issue・コメント・列・ブランチ・PR・ボード） | [GitHub に公式の MCP と github-ops で書く](references/github-write.md) |
| 公式の MCP にない操作を、`pecot-github-ops.yml` で実行する | [github-ops で書く](references/github-ops.md) |
| GitHub の公式の MCP をつなぐ | [公式の MCP をつなぐ](references/official-mcp.md) |
| ボードの現在の状態を読む | [ボードの現在の状態を読む](references/board-state.md) |
| Issue の機能（フィールド・担当者・マイルストーンなど）を名前で指定する | [Issue の機能を名前で指定する](references/issue-attributes.md) |
| ボードのステータス（`Blocked` と `Ready` の違い、ステータスを変更するもの） | [ボードステータス](references/board-status.md) |
| ステータスを自動で修正するワークフローを配置したい | [ボードを自動で修正するワークフロー](references/board-sync-workflow.md) |
| PR の作成時に自動でレビューを実行するワークフローを配置・運用したい | [自動レビューのワークフロー](references/review-workflow.md) |
| PR をマージした結果を Epic と後続の Issue に記録するワークフローを配置・運用したい | [引き継ぎのワークフロー](references/handoff-workflow.md) |
| PR がマージされた後に手元を片付ける | [マージされた後の片付け](references/after-merge.md) |
| マージ方法の使い分け | [マージ方法の使い分け](references/merge-strategy.md) |
| スキル一覧・役割 | [スキル一覧](references/skills.md) |
| 認証・設定ファイル | [認証・設定ファイル](references/auth-config.md) |
| エラーとトラブルシューティング | [トラブルシューティング](references/troubleshooting.md) |
| フラグシステムの仕組み | [フラグ一覧](references/flags.md) |
| speckit / 仕様駆動開発、前提の PR にスタックする手順（着手、PR、マージ、再スタック） | [仕様駆動開発フロー](references/spec-driven-workflow.md) |
| Issue/PR フロー基本ルール | [Issue/PR フロー基本ルール](references/issue-flow-rules.md) |
| スキルが起動するエージェントのモデルの選択 | [エージェントのモデル](references/agent-models.md) |
| サブエージェントに委譲する条件と、サブエージェントを起動する箇所ごとの理由 | [サブエージェントの使い方](references/subagent-usage.md) |
| 計画を書く前に Issue と依頼の曖昧な点を利用者に聞き、計画の Rules にシナリオを書く | [clarify と計画のシナリオ](references/plan-clarify.md) |
| スキルが利用者に質問する・承認を求める | [利用者に聞く](references/ask-user.md) |
| 計画の Rules のシナリオのテストを実行する（実装の Step、PR のレビューの指摘を修正した後） | [CUJ の実行方法](references/cuj-run.md) |

### Step 3: 質問に答える

読んだページの手順と値で答える。pecot-workflow の機能は MCP ツールだけで使うので、入力は MCP ツールの定義から答える。
