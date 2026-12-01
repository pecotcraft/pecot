---
pecot-workflow: major
pecot-actions: major
workflow-core: patch
---

w-release を消した後に残った、リリースの機能の取り残しを消した。
`project_link` の入力 `changelog_file`・`package`・`clear_packages`・`release_type` と、`project_get` の出力の同じ項目が無くなる。設定ファイルに残ったこれらの鍵は、読むときに捨てる。
`pr_check` から、同梱のテンプレート `pecot-template://pr/release` が無くなる。
題の scope を nx の project と比べる確認（`title-scope`）も無くなる。
release-check の action は alert だけを確かめる。入力 `version`・`package` と、Nx でないリポの CHANGELOG・タグ・コミットの確認が無くなる。
