# Contract: Resources と Skills Extension での配信

MCP の [Resources](https://modelcontextprotocol.io/specification/2026-07-28/server/resources) と [Skills Extension](https://github.com/modelcontextprotocol/ext-skills) の仕様に従い、応答は公式の SDK が作成する。
この文書には、pecot-visual が決める値だけを記載する。

| 項目 | 値 |
|---|---|
| `resources/list` | 3 つのスキルの `SKILL.md` |
| `resources/templates/list` | `skill://{+path}` |
| `resources/read` | スキルのすべてのファイル |
| 拡張の識別子 | `io.modelcontextprotocol/skills` |
| 配信するスキル | `v-drawio`・`v-evidence`・`v-slidev` |
| URI | `skill://<スキルの名前>/<相対パス>`。組織名の接頭辞は使用しない |
| `directoryRead` | 提供する（SDK の既定） |
| 配信しない条件 | 環境変数 `PECOTV_SKILLS` が `off` |

プラグインの `.mcp.json` は、`pecot-visual` サーバーの `env` に `PECOTV_SKILLS=off` を設定する。
