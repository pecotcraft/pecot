# Quickstart: pecot-visual のスキルを MCP サーバーから配信する

実装の後に、次の順で確認する。

## 1. `skill_read` でスキルを読み出す

build したサーバーを MCP Inspector の `--cli` で起動し、`skill_read` を呼び出す。形は [contracts/skill-read.md](contracts/skill-read.md) にある。

| 入力 | 期待結果 |
|---|---|
| `name` が `v-evidence` | `text` が `skills/v-evidence/SKILL.md` の内容と一致する |
| `name` が `v-drawio`、`path` が `references/xml-structure.md` | `text` がファイルの内容と一致する |
| `name` が `v-unknown` | `kind` が `skill-not-found` になり、`detail` に 3 つのスキルの名前がある |
| `name` が `v-drawio`、`path` が `../v-slidev/SKILL.md` | `kind` が `skill-file-not-found` になる |

環境変数 `PECOTV_SKILLS=off` を設定して起動すると、ツールの一覧に `skill_read` が無い。

## 2. パッケージにスキルがある

`publish-mcp-dist.sh` が作成した配布ツリーの `skills/` が、同じ commit の `plugins/pecot-visual/skills/` と一致する。

プラグインの無いクライアントで読めないファイルが残っていないことは、[contracts/skill-resources.md](contracts/skill-resources.md) の「検査」のテストで確認する。

## 3. 成果物を作成する

プラグインを導入せず、MCP サーバーだけを設定した子の Claude Code を、リポジトリの外のディレクトリで起動し、成果物の作成を依頼する。手順は `agent-cli-check` スキルに従う。

| 使用するスキル | 期待結果 |
|---|---|
| v-evidence | `skill_read` を呼び出し、xlsx が作成される |
| v-drawio | 表示用 HTML・PNG・PDF が作成される |
| v-slidev | `slide_lint` の違反が無いスライドが作成される |

## 4. Skills Extension で配信する

1. MCP サーバーだけを設定した Claude Code を対話モードで起動し、スキルの一覧に 3 つのスキルがあることを確認する
2. pecot-visual のプラグインを導入した Claude Code で、同じスキルが 1 つずつだけ表示されることを確認する

## 5. AWS Quick のデスクトップ版で確認する

パッケージを公開した後に、利用者が自分の端末で確認する。

1. 手動で取り込んだ pecot-visual のスキルを削除する
2. 利用者向けの文書の手順で、MCP サーバーを追加する
3. エビデンス・図・スライドの作成を 1 つずつ依頼し、それぞれ成果物が作成されることを確認する
