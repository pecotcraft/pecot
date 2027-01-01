# リポジトリのルート直下のディレクトリ

ルート直下の `.` で始まらないディレクトリは、次の表のものだけにします。
`.` で始まるディレクトリと、ルート直下のファイルは、この決まりの対象外です。
`.githooks/pre-commit/check-root-entries.sh` が、追跡しているファイルの先頭のディレクトリを、この表と同じ一覧と比べて止めます。

| 名前 | 役割 |
|:---|:---|
| `actions` | 利用者のワークフローが読むものだけ。action の `action.yml`・`dist/`（`actions/<処理>/`）と、pecot-actions のワークフロー（`actions/workflows/`）。ソースは `libs/actions/` |
| `libs` | 利用者に配布する製品の部品（`libs/<name>/`） |
| `plugins` | 配布するプラグイン（`plugins/<name>/`） |
| `specs` | Spec Kit の仕様 |
| `tools` | このリポの開発ツール（`tools/<name>/`）と、開発ツールの `.feature`（`tools/features/`）。利用者に配布しない |

## 一覧を増やすとき

一覧を増やすには、ユーザーの明示の同意が要ります。

- エージェントは、自分の判断で一覧を増やさない。hook を通すために増やすこともしない
- 増やしたいときは、名前・置くもの・既存の置き場所では足りない理由をユーザーに示し、同意を得てから直す
- hook の `ALLOWED` とこの表は、同じ変更で直す。一方だけだと `test_check_root_entries.py` が落ちる

## project の中のディレクトリ

コードとテストは、nx の project に配置します。
次の決まりのうち、`.githooks/pre-commit/check-project-layout.sh` が確かめるのは 3 つです。`project.json` の場所、`scripts`・`lib` という名前のディレクトリ、プラグインの直下の `bin/` です。追跡しているファイルのパスが外れていると、終了コード 1 で終了します。
`.githooks/pre-commit/check-tool-files.mjs` は、MCP サーバのツールの決まりのうち、次の 2 つを確かめます。違反があると、終了コード 1 で終了します。

- 1 つのファイルに、2 つ以上のツールの定義が無いこと
- テストに、ツールの件数と 1 以上の数値の比較と、プラグインのツールの総数の記載が無いこと

一部のツールの件数の記載、ツールの名前の一覧、文書は、`check-tool-files.mjs` の検査の対象外です。ほかの決まりも、hook では確かめません。

ディレクトリとファイルの決まりは、次のとおりです。

- `project.json` は、`plugins/<name>/`・`libs/<name>/`・`tools/<name>/` だけに配置する。例外は、hook の project の `.githooks/project.json` と、開発ツールの `.feature` を持つ project の `tools/project.json` だけにする
- `.` で始まるディレクトリには、その名前のツールが読むファイルだけを配置する
- project の中では、処理を `src/`、テストを `tests/`、コマンドの入口を `bin/` に配置する
- `.feature` と step 定義は、project の直下の `features/` に配置する。`tests/` の中には配置しない
  - 開発ツールの `.feature` は、`tools/features/` に配置する。step 定義は、各 project の `features/steps/` に配置する
- `scripts` と `lib` という名前のディレクトリは作成しない
- MCP サーバを提供するプラグインは、`src/`・`tests/`・`bin/` を `cli/` の中に配置する
  - `features/` は `cli/` の中に配置せず、プラグインの直下に配置する。step 定義が読む依存は、プラグインの直下の `package.json` に記載する
  - プラグインの直下の `bin/` は作成しない。Claude Code が、プラグインの直下の `bin/` を Bash ツールの `PATH` に追加するため（[Plugin components](https://code.claude.com/docs/en/plugins/components)）
- MCP サーバのツールの処理とテストは、ツールごとに 1 つのファイルに記載する。ファイル名は、ツールの名前の `_` を `-` に置き換えた名前とする。スキルの内容は、そのスキルのディレクトリだけに記載する
  - ツールの一覧のファイル・共通の処理・インタフェース定義書・`.feature` は対象外にする
- MCP サーバのツールとスキルの、件数と名前の一覧は、定義から計算する。テストと文書に手で記載しない

### 名前を変更しない場所

次の場所の `scripts` と `lib` は、名前を変更しません。hook の `EXEMPT` とこの表は、同じ変更で修正します。表に行を追加するには、ユーザーの明示の同意が要ります。

| 場所 | 理由 |
|:---|:---|
| `.specify/` | Spec Kit が生成し、Spec Kit のコマンドが読む |
| `plugins/pecot-visual/assets/slidev/` | 利用者の Slidev のプロジェクトに、同じ名前のディレクトリで同期する |

## 新しいものの置き場所

ルートに新しいディレクトリを作らず、まず次の置き場所に入れます。

| 置くもの | 置き場所 |
|:---|:---|
| 1 つのプラグイン・ライブラリ・開発ツールだけが使うスクリプト（手で打つものも含む） | `plugins/<name>/cli/bin/`・`libs/<name>/bin/`・`tools/<name>/bin/` |
| 複数のプロジェクトにまたがり、install・CI・リリース・hook から呼ぶスクリプト | `tools/ci/bin/` |
| hook | `.githooks/<stage>/`（`pre-commit` / `commit-msg` / `pre-push`） |
| hook が共有する関数 | `.githooks/src/` |
| hook のテスト | `.githooks/tests/` |
| CI・リリース・テストレポート・ドキュメントサイトの処理のテスト | `tools/ci/tests/` |
| プラグインの中身 | `plugins/<name>/` |
| 利用者に配布する製品の部品（プラグインに同梱するライブラリと、action のソース） | `libs/<name>/` |
| このリポの開発ツール（利用者に配布しない） | `tools/<name>/` |
| 開発ツールの `.feature` | `tools/features/` |
| ワークフロー | `.github/workflows/` |
| 利用者のリポが `uses:` で呼ぶ action のソース・テスト・定義書 | `libs/actions/` |
| action の `action.yml`・`dist/` と、pecot-actions のワークフロー | `actions/` |
| 作業ファイル・スクラッチ | `.pecot/work/<Issue番号>/` |
