---
paths:
  - "plugins/*/.claude-plugin/plugin.json"
  - "plugins/*/.mcp.json"
  - "plugins/*/hooks/hooks*.json"
  - ".claude-plugin/marketplace.json"
  - "README.md"
  - "plugins/*/README.md"
  - "plugins/*/cli/docs/mcp-dist-README.md"
  - "plugins/*/hooks/README.md"
  - "actions/README.md"
---

# manifest・データ置き場・名前・README を編集する前に

## manifest

pecot-workflow・pecot-visual・pecot-tools は、`.claude-plugin/plugin.json` と `.mcp.json` を持ちます。
pecot-coordinator は MCP サーバと hooks を持たず、`.claude-plugin/plugin.json` だけを持ちます。

- `version` はリリース時に nx が `.claude-plugin/plugin.json` を書き換える
- `context7` は、`/mcp` に `headers` の `Authorization: Bearer ${CONTEXT7_API_KEY:-}` を付ける
- manifest の形は `plugins/<名前>/cli/tests/plugin-manifests.test.ts` が確認する。pecot-coordinator は `plugins/pecot-coordinator/tests/plugin-layout.test.ts` が確認する

## データ置き場は 3 段で解決する

解決順は次のとおりです。
データ置き場を解決するのは pecot-visual だけで、`cli/src/infra/_shared/dependency-root.ts` で解決します。
pecot-workflow と actions は、次の値を読みません。

1. `CLAUDE_PLUGIN_DATA`
2. `PLUGIN_DATA`
3. `$XDG_DATA_HOME/pecot/<project 名>`（`XDG_DATA_HOME` が絶対パスでなければ `~/.local/share/pecot/<project 名>`）

- プラグイン別の変数（`PECOT_DATA_DIR` など）を足さない。
  SessionStart の hook で置き場を Bash へ渡す仕組みも作らない。クライアントが置き場を渡さない起動は 3 段目で解決される
- `PLUGIN_DATA` は 1 プラグイン専用の置き場で、project 名の階層が付かない。
  単体配布の MCP 登録の `env` にだけ書く案内にし、シェルで export する案内を書かない。複数プラグインが同じ `runtime/` を奪い合うためである
- pecot-visual は、解決した置き場の `mcp-dist/` に依存を置く

## 名前は 4 層に分ける

| 層 | 名前 | 使う場所 |
|:--|:----|:-------|
| 利用者が入力する層 | `pecot-w` / `pecot-v` / `pecot-t` / `pecot-c` | プラグイン名、スキルの名前空間 |
| リポの層 | `pecot-workflow` / `pecot-visual` / `pecot-tools` / `pecot-coordinator` | ディレクトリ、nx project、release group、タグ、MCP サーバのキー |
| 作業の層 | `pecot` / `pecotv` / `pecot-tools` | 作業ディレクトリ（`.pecot/` / `.pecotv/`）、リポの中の npm のパッケージ名、stderr の接頭辞。据え置く（CLI のコマンドは #794・#795・#796 でなくした） |
| 単体配布の層 | `@pecot/visual-mcp` / `@pecot/tools-mcp` / `@pecot/workflow-mcp`（bin は `pecot-visual-mcp` / `pecot-tools-mcp` / `pecot-workflow-mcp`） | MCP の単体配布の npm のパッケージ名と bin。スコープ `@pecot` の後ろに機能の名前を置く |

MCP サーバのキーはリポの層（`pecot-visual` / `pecot-visual-playwright` / `pecot-tools`）にします。キーはツール名の一部になります。
キー・`MCP_SERVER_NAME`・スキルとエージェント本文のサーバ名を同時に揃えます。

pecot-tools のパッケージ名・配布物名・MCP サーバのキーには `aws` を入れません。awscli 以外の CLI を足すときは、
ツール名の接頭辞（`aws_` など）だけを分けて同じサーバに同居させます。

## README はドキュメントサイトへの案内だけにする

ルート以外の README は、題・紹介の 1 文・ドキュメントサイトの該当ページへのリンク・ライセンスの 1 行だけにします。ドキュメントサイトの URL は `https://pecotcraft.github.io/pecot/` です。

- 対象は、プラグインの `README.md`・`hooks/README.md`・`cli/docs/mcp-dist-README.md` と、`actions/README.md`
- リンクはリリース版の URL にする
- 開発者向けの README と CONTRIBUTING は置かない。開発の決まりは `.claude/rules/`、手順は `.claude/skills/` に書く
- バッジは置かない
