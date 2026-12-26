# Contract: スキルが使用するファイル

スキルの手順が使用するファイルを、プラグインを導入していないクライアントに提供する方法を定める。
2026-12-25 に、`skills/` の 18 ファイルと `agents/v-diagram-creator.md` に記載されたパスとリンクをすべて抽出して作成した。

## スキルのディレクトリの中のファイル

MCP の Resources が、次のファイルをすべて提供する。`skill_read` も、同じ URI で同じ内容を返す。どれも UTF-8 のテキストで、画像などのバイナリのファイルは無い。

| スキル | ファイル | 現在の手順の問題 | 変更 |
|---|---|---|---|
| v-drawio | `SKILL.md`、`references/` の poster の `DESIGN.md`、`xml-structure.md` | `SKILL.md` の出力先だけ（「成果物の出力先」の節） | 「成果物の出力先」の節のとおり |
| v-drawio | `references/architecture/` の AWS と Azure の `DESIGN.md`、Azure の `ICONS.md` | 手で記載したサービスの一覧が古くなる | サービスの図形は `drawio_search` で検索する。`ICONS.md` は削除する |
| v-drawio | `references/infographic/ja/DESIGN.md`・`references/infographic/en/DESIGN.md` | 名前と説明の行のほかは同じ内容 | `references/infographic/DESIGN.md` にまとめる |
| v-drawio | `references/poster/swimlane-flow/samples/swimlane-flow.drawio` | `DESIGN.md` が、`ls` でサンプルを探すよう指示している | `ls` の代わりに、サンプルのファイルの相対パスを記載する |
| v-drawio | `references/drawio-export.md` | アイコンを `${CLAUDE_PLUGIN_ROOT}` の下の `ls` で選ぶよう指示している | `drawio_search` で検索する指示にする |
| v-slidev | `SKILL.md`、`references/` の `project-sync.md`・`procedure-outline-guide.md`・`pptx-conversion.md` | 無い | 無い |
| v-slidev | `references/implementation-guide.md` | v-drawio の `SKILL.md` を `${CLAUDE_PLUGIN_ROOT}` の下のパスで参照している | スキルの名前 `v-drawio` と、スキルの中の相対パスで参照する |
| v-evidence | `SKILL.md`、`references/evidence-spec.md` | 出力先だけ（「成果物の出力先」の節） | 「成果物の出力先」の節のとおり |

## スキルのディレクトリの外のファイル

| ファイル | 使用するもの | 現在の状態 | 変更 |
|---|---|---|---|
| `agents/v-diagram-creator.md` の作成の手順 | エージェント | パッケージに含まれない。スキルからも読み出せない | 必要な手順を `skills/v-drawio/SKILL.md` に移動し、エージェントの定義を削除する |
| `assets/drawio-icons/` の SVG | `drawio_create` | パッケージに含まれ、サーバーが SVG を図に埋め込む | 無い |
| `assets/drawio-icons/` のファイル名 | エージェント | エージェントが `ls` で読む。パッケージの場所を読めないクライアントでは選べない | `drawio_search` で検索できるようにする |
| `assets/slidev/THEME.md` | エージェントと、テーマの作者 | テーマの宣言に誤りがあると、エラーがパッケージの中の絶対パスを案内する | `skills/v-slidev/references/theme-declaration.md` に移動し、エラーは URI `skill://v-slidev/references/theme-declaration.md` も案内する |
| `assets/slidev/` の実行環境と検査の設定、`vendor/text-rules` | `slide_*`・`file_*`・`drawio_create` | パッケージに含まれ、サーバーだけが読む | 無い |
| テーマのレイアウトの仕様 | エージェント | `slide_page` が `reference` と `includes` で全文を返す | 無い |

## 成果物の出力先

v-drawio と v-evidence の既定の出力先は `<project_root>/.pecotv/work/` で、プロジェクトのディレクトリがあることを前提にしている。
プロジェクトのディレクトリが無いクライアントでは、エージェントが読み書きできるフォルダーを出力先にすることを、手順に追加する。そのようなフォルダーを特定できないときは、利用者に質問する。v-evidence は Phase 1、v-drawio は Phase 2 で変更する。

## 検査

- スキルのファイルに `${CLAUDE_PLUGIN_ROOT}` が残っていないことを、テストで確認する
- スキルのファイルが参照する相対パスのファイルが、すべてスキルの中にあることを、テストで確認する
