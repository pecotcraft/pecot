# リポジトリのルート直下のディレクトリ

ルート直下の `.` で始まらないディレクトリは、次の表のものだけにします。
`.` で始まるディレクトリと、ルート直下のファイルは、この決まりの対象外です。
`.githooks/pre-commit/check-root-entries.sh` が、追跡しているファイルの先頭のディレクトリを、この表と同じ一覧と比べて止めます。

| 名前 | 役割 |
|:---|:---|
| `actions` | 利用者のワークフローが読むものだけ。action の `action.yml`・`dist/`（`actions/<処理>/`）と、pecot-actions のワークフロー（`actions/workflows/`）。ソースは `libs/actions/` |
| `libs` | ライブラリ（`libs/<name>/`） |
| `plugins` | 配布するプラグイン（`plugins/<name>/`） |
| `specs` | Spec Kit の仕様 |

## 一覧を増やすとき

一覧を増やすには、ユーザーの明示の同意が要ります。

- エージェントは、自分の判断で一覧を増やさない。hook を通すために増やすこともしない
- 増やしたいときは、名前・置くもの・既存の置き場所では足りない理由をユーザーに示し、同意を得てから直す
- hook の `ALLOWED` とこの表は、同じ変更で直す。一方だけだと `test_check_root_entries.py` が落ちる

## project の中のディレクトリ

コードとテストは、nx の project に配置します。
`.githooks/pre-commit/check-project-layout.sh` が、追跡しているファイルのパスを次の決まりと比べ、外れたパスがあれば終了コード 1 で終了します。

- `project.json` は、`plugins/<name>/` と `libs/<name>/` だけに配置する。hook の project の `.githooks/project.json` だけを例外にする
- `.` で始まるディレクトリには、その名前のツールが読むファイルだけを配置する
- project の中では、処理を `src/`、テストを `tests/`、コマンドの入口を `bin/` に配置する
- `scripts` と `lib` という名前のディレクトリは作成しない
- MCP サーバを提供するプラグインは、`src/`・`tests/`・`bin/` を `cli/` の中に配置する
  - プラグインの直下の `bin/` は作成しない。Claude Code が、プラグインの直下の `bin/` を Bash ツールの `PATH` に追加するため（[Plugin components](https://code.claude.com/docs/en/plugins/components)）

### 名前を変更しない場所

次の場所の `scripts` と `lib` は、名前を変更しません。hook の `EXEMPT` とこの表は、同じ変更で修正します。表に行を追加するには、ユーザーの明示の同意が要ります。

| 場所 | 理由 |
|:---|:---|
| `.specify/` | Spec Kit が生成し、Spec Kit のコマンドが読む |
| `plugins/pecot-visual/assets/slidev/` | 利用者の talk-dir に、同じ名前のディレクトリで同期する |
| `plugins/pecot-workflow/skills/w-pr/scripts/` | #1434 が、中のスクリプトの処理を MCP サーバのツールとして実装し、ディレクトリを削除する。同じ変更で、この行を削除する |

## 新しいものの置き場所

ルートに新しいディレクトリを作らず、まず次の置き場所に入れます。

| 置くもの | 置き場所 |
|:---|:---|
| 1 つのプラグイン・ライブラリだけが使うスクリプト（手で打つものも含む） | `plugins/<name>/cli/bin/`・`libs/<name>/bin/` |
| 複数のプロジェクトにまたがり、install・CI・リリース・hook から呼ぶスクリプト | `libs/ci/bin/` |
| hook | `.githooks/<stage>/`（`pre-commit` / `commit-msg` / `pre-push`） |
| hook が共有する関数 | `.githooks/src/` |
| root 共通のテスト | `.githooks/tests/` |
| プラグインの中身 | `plugins/<name>/` |
| ライブラリ | `libs/<name>/` |
| ワークフロー | `.github/workflows/` |
| 利用者のリポが `uses:` で呼ぶ action のソース・テスト・定義書 | `libs/actions/` |
| action の `action.yml`・`dist/` と、pecot-actions のワークフロー | `actions/` |
| 作業ファイル・スクラッチ | `.pecot/work/<Issue番号>/` |
