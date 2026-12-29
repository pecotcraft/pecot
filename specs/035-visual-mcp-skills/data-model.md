# Data Model: pecot-visual のスキルを MCP サーバーから配信する

ファイルに保存するデータは無い。サーバーは起動時にファイルを読み込み、内容をメモリに格納する。

## スキルのカタログ

SDK の `SkillCatalog` をそのまま使用し、同じ役割の型を定義しない。

| 項目 | 内容 |
|---|---|
| ディレクトリ | `plugins/pecot-visual/skills/`。パッケージでは `skills/` |
| 読み込み | サーバーの起動時に 1 回。読み込みに失敗したときは、理由を標準エラー出力に記載し、終了コード 1 で終了する |
| スキルの名前 | `SKILL.md` の frontmatter の `name`。ディレクトリの名前と一致する |
| ファイルの URI | `skill://<スキルの名前>/<相対パス>` |
| スキルのファイル | スキルのディレクトリの中のすべてのファイル。どれも UTF-8 のテキスト |

## 図形の一覧

`assets/drawio-shapes/` の JSON のファイル。スクリプトが作成し、手で編集しない。

| 項目 | 内容 |
|---|---|
| `drawioVersion` | 作成に使用した draw.io のバージョン |
| `drawioCommit` | 図形を取得した draw.io の commit |
| `shapes[].library` | `aws` か `azure` |
| `shapes[].title` | 図形の名前。例は `Bedrock` |
| `shapes[].style` | draw.io の図形の style の文字列。変更せずに保存する |
| `shapes[].width`・`shapes[].height` | 図形の標準の大きさ |
| `shapes[].tags` | 検索に使用する語 |

線画のアイコンは、一覧のファイルを作成せず、`assets/drawio-icons/` のファイル名から検索する。

## 配信の設定

| `PECOTV_SKILLS` | スキルの Resources | Skills Extension | `skill_read` |
|---|---|---|---|
| 設定なし | 提供する | 提供する | 提供する |
| `off` | 提供しない | 提供しない | 提供しない |

`off` 以外の値は、設定なしと同じ扱いにする。
