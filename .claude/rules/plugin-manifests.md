---
paths:
  - "plugins/*/.claude-plugin/plugin.json"
  - "plugins/*/plugin.json"
  - "plugins/*/.github/plugin/plugin.json"
  - "plugins/*/.mcp.json"
  - "plugins/*/mcp.json"
  - "plugins/*/hooks/hooks*.json"
  - "plugins/*/com.github.copilot/**"
  - ".claude-plugin/marketplace.json"
  - ".github/plugin/marketplace.json"
  - "README.md"
  - "plugins/*/README.md"
  - "plugins/*/scripts/release/mcp-dist-README.md"
  - "plugins/*/hooks/README.md"
  - "actions/README.md"
---

# manifest・データ置き場・名前・README を編集する前に

## manifest は 2 重に持つ

pecot-workflow・pecot-visual・pecot-tools は、2 つのクライアントが別のファイルを読むため manifest を 2 組持ちます。
pecot-coordinator は MCP サーバと hooks を持たず、同じ 2 つの `plugin.json` だけを持ちます。マーケットプレイスは Claude Code の側にだけ載せます。

| クライアント | 読むファイル |
|:-----------|:----------|
| Claude Code | `.claude-plugin/plugin.json` と `.mcp.json`（`$schema` は無視する） |
| GitHub Copilot CLI | `$schema` が Agent Plugins 1.0.0 の、ルートの `plugin.json` と `mcp.json`（`.claude-plugin/` より優先する） |

- `name`・`version`・MCP サーバのキー・`command`・`args` を 2 組で一致させる。`args` は、データ置き場の変数名（`${CLAUDE_PLUGIN_DATA}` と `${PLUGIN_DATA}`）だけが違う。`version` はリリース時に nx が両方を書き換える
- `mcp.json` に `env` を書かない。置き場はクライアントが MCP へ渡す `PLUGIN_DATA`・`CLAUDE_PLUGIN_DATA` で決まる
- `.github/plugin/plugin.json` は持たない。Copilot CLI は 1.0 形式のプラグインでは読まない
- Copilot CLI の hooks は `com.github.copilot/hooks/hooks.json` に置く。エージェントは `com.github.copilot/agents` に置く
  - 2 つのプラグインとも実ファイルを置く。`name`・`description`・本文は、`agents/` の同名のファイルと同じにする
  - frontmatter は、`name`・`description`・`tools`・`include-custom-instructions` だけにする（#551）
    - Copilot は `disallowedTools`・`autoCompactWindow` を読まず、警告を出す。ツールは使えるものの一覧（`tools`）で絞る
    - `model` を書かない。auto で定義に `model` があると `400 model_not_supported` になるため（#416）
  - `tools` の値は `plugins/pecot-workflow/cli/tests/hooks/lib/agent-definitions.test.ts` が固定する
- リモートの MCP サーバの `type` は、`.mcp.json` が `"http"`、`mcp.json` が `"streamable-http"` にする。1.0 のスキーマは `http` を認めない。`url` は同値
  - 例外は `context7`。`.mcp.json` は `/mcp` に `headers` の `Authorization: Bearer ${CONTEXT7_API_KEY:-}` を付ける。`mcp.json` は、1.0 §7.2.1 が headers の変数の展開と資格情報を禁じるので、`/mcp/oauth` で `headers` を持たない
- 一致は `plugins/<名前>/cli/tests/plugin-manifests.test.ts` が確認する。pecot-coordinator は `plugins/pecot-coordinator/tests/plugin-layout.test.ts` が確認する

## データ置き場は 3 段で解決する

解決順は次のとおりです。
pecot-workflow は `libs/workflow-core/src/infra/paths.ts` の `dataDirectory` で解決します。
pecot-visual は `cli/src/infra/_shared/dependency-root.ts` で解決します。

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
| 利用者が入力する層 | `pecot-w` / `pecot-v` / `pecot-t` / `pecot-c` | プラグイン名、スキルの名前空間、Copilot のインストール先 |
| リポの層 | `pecot-workflow` / `pecot-visual` / `pecot-tools` / `pecot-coordinator` | ディレクトリ、nx project、release group、タグ、MCP サーバのキー |
| 作業の層 | `pecot` / `pecotv` / `pecot-tools` | 作業ディレクトリ（`.pecot/` / `.pecotv/`）、リポの中の npm のパッケージ名、stderr の接頭辞。据え置く（CLI のコマンドは #794・#795・#796 でなくした） |
| 単体配布の層 | `@pecot/visual-mcp` / `@pecot/tools-mcp` / `@pecot/workflow-mcp`（bin は `pecot-visual-mcp` / `pecot-tools-mcp` / `pecot-workflow-mcp`） | MCP の単体配布の npm のパッケージ名と bin。スコープ `@pecot` の後ろに機能の名前を置く |

MCP サーバのキーはリポの層（`pecot-visual` / `pecot-visual-playwright` / `pecot-tools`）にします。Copilot CLI はキーを
そのままツール名の前置きにし、同名のキーは後から読んだものが勝つためです。キー・`MCP_SERVER_NAME`・スキルとエージェント本文の
サーバ名・単体配布の登録例を同時に揃えます。

pecot-tools のパッケージ名・配布物名・MCP サーバのキーには `aws` を入れません。awscli 以外の CLI を足すときは、
ツール名の接頭辞（`aws_` など）だけを分けて同じサーバに同居させます。

## README は公開サイトへの案内だけにする

ルート以外の README は、題・紹介の 1 文・公開サイト（`https://pecotcraft.github.io/pecot/`）の該当ページへのリンク・ライセンスの 1 行だけにします。利用者が読む中身は、`libs/interface-spec/docs/` の rst に書きます。

- 対象は、プラグインの `README.md`・`hooks/README.md`・`scripts/release/mcp-dist-README.md` と、`actions/README.md`
- リンクはリリース版の URL にする
- 開発者向けの README と CONTRIBUTING は置かない。開発の決まりは `.claude/rules/`、手順は `.claude/skills/` に書く
- バッジは置かない
