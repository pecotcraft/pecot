# Quickstart: pecot-visual のスキルを MCP サーバーから配信する

実装の後に、次の順で確認する。

## 1. Resources を読み出す

build したサーバーを MCP Inspector の `--cli` で起動する。形は [contracts/skills-extension.md](contracts/skills-extension.md) と [contracts/skill-read.md](contracts/skill-read.md) にある。

| 呼び出し | 期待結果 |
|---|---|
| `resources/list` | 3 つのスキルの `SKILL.md` の URI が返る |
| `resources/read` で `skill://v-drawio/references/xml-structure.md` を読む | `skills/v-drawio/references/xml-structure.md` の内容と一致する |
| `skill_read` で同じ URI を読む | `contents` が `resources/read` の結果と一致する |
| `skill_read` で `skill://v-unknown/SKILL.md` を読む | `kind` が `skill-resource-not-found` になり、`detail` に 3 つのスキルの URI がある |

環境変数 `PECOTV_SKILLS=off` を設定して起動すると、スキルの Resources と `skill_read` が無い。

## 2. パッケージにスキルがある

`publish-mcp-dist.sh` が作成した配布ツリーの `skills/` が、同じ commit の `plugins/pecot-visual/skills/` と一致する。

プラグインの無いクライアントで読めないファイルが残っていないことは、[contracts/skill-resources.md](contracts/skill-resources.md) の「検査」のテストで確認する。

## 3. 成果物を作成する

プラグインを導入せず、MCP サーバーだけを設定した子の Claude Code を、リポジトリの外のディレクトリで起動し、成果物の作成を依頼する。手順は `agent-cli-check` スキルに従う。

| 使用するスキル | 期待結果 |
|---|---|
| v-evidence | `skill_read` を呼び出し、xlsx が作成される |
| v-drawio | サブエージェントを起動せず、表示用 HTML・PNG・PDF が作成される |
| v-drawio（Bedrock と Aurora を含む AWS の構成図） | `drawio_search` を呼び出し、2 つの図形が PNG に描かれる |
| v-slidev | サブエージェントを起動せず、`slide_lint` の違反が無いスライドが作成される |

## 4. Skills Extension で配信する

1. MCP サーバーだけを設定した Claude Code を対話モードで起動し、スキルの一覧に 3 つのスキルがあることを確認する
2. pecot-visual のプラグインを導入した Claude Code で、同じスキルが 1 つずつだけ表示されることを確認する

## 5. AWS Quick のデスクトップ版で確認する

パッケージを公開した後に、利用者が自分の端末で確認する。

1. 手動で取り込んだ pecot-visual のスキルを削除する
2. 利用者向けの文書の手順で、MCP サーバーを追加する
3. エビデンス・図・スライドの作成を 1 つずつ依頼し、それぞれ成果物が作成されることを確認する
