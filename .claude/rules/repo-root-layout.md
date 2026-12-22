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

## 新しいものの置き場所

ルートに新しいディレクトリを作らず、まず次の置き場所に入れます。

| 置くもの | 置き場所 |
|:---|:---|
| 1 つのプラグイン・ライブラリだけが使うスクリプト（手で打つものも含む） | `plugins/<name>/scripts/`・`libs/<name>/` |
| 複数のプロジェクトにまたがり、install・CI・リリース・hook から呼ぶスクリプト | `libs/ci/bin/` |
| hook | `.githooks/<stage>/`（`pre-commit` / `commit-msg` / `pre-push`） |
| hook が共有する関数 | `.githooks/src/` |
| hook のテスト | `.githooks/tests/` |
| CI・リリース・テストレポート・公開サイトの処理のテスト | `libs/ci/tests/` |
| プラグインの中身 | `plugins/<name>/` |
| ライブラリ | `libs/<name>/` |
| ワークフロー | `.github/workflows/` |
| 利用者のリポが `uses:` で呼ぶ action のソース・テスト・定義書 | `libs/actions/` |
| action の `action.yml`・`dist/` と、pecot-actions のワークフロー | `actions/` |
| 作業ファイル・スクラッチ | `.pecot/work/<Issue番号>/` |
