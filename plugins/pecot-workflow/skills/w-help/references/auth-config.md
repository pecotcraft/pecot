# 認証・設定ファイル

w-onboarding の Step 5 で自動レビューと引き継ぎを導入するときと、`workflow_doctor` の結果を読むときに読む。

## エージェント用の認証

GitHub Actions の上で動く処理（自動レビューなど）が、同じ名前で読む変数と secret。
Settings > Secrets and variables > Actions に、リポか organization の単位で登録する。

| 名前 | 種類 | 中身 |
|---|---|---|
| `PECOT_AGENT_APP_CLIENT_ID` | 変数 | github-ops（`pecot-github-ops.yml`）に必須。GitHub App の Client ID。自動レビューと引き継ぎは読まない |
| `PECOT_AGENT_APP_PRIVATE_KEY` | secret | github-ops に必須。その App の秘密鍵。自動レビューと引き継ぎは読まない |
| `CLAUDE_CODE_OAUTH_TOKEN` | secret | モデルの利用の認証。既定。`claude setup-token` で作る |
| `PECOT_AGENT_ANTHROPIC_FEDERATION_RULE_ID`・`_ORGANIZATION_ID`・`_SERVICE_ACCOUNT_ID`・`_WORKSPACE_ID` | 変数 | Workload Identity Federation。`CLAUDE_CODE_OAUTH_TOKEN` が無いときに使う。4 つすべてが要る |

- Claude の GitHub App が自動レビューの GitHub のトークンを発行する。App をリポにインストールすれば足り、登録する名前は無い
- 引き継ぎのワークフローは実行の `GITHUB_TOKEN` を使う
- github-ops の鍵（`PECOT_AGENT_APP_*`）を登録しても、自動レビューと引き継ぎの投稿者は替わらない
- App にインストールで与える権限は、github-ops の操作が要る権限の合計にする。ワークフローはトークンを発行するときに、自分に要る権限だけに絞る
- そろっているかは MCP ツール `workflow_doctor` で確かめる。secret と変数の名前は github-ops の `workflow-doctor` の操作がリポの App の token で読み、その結果を `workflow_doctor` に渡す。github-ops を実行できないときは、その項目を `skipped` で出力する
- App にインストールで与えた権限は、`workflow-doctor` では読めない。GitHub の App の設定画面の Permissions で確かめる

## 設定ファイル

| ファイル | 内容 |
|---------|------|
| `.pecot/config/projects/*.json` | プロジェクト設定（自動生成される） |
