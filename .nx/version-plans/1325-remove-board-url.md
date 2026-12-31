---
pecot-workflow: patch
workflow-core: patch
pecot-actions: patch
---

設定ファイルに、ボードの URL（`board_url`）を記録しない。既存の `board_url` は無視する。
`project_activate` の次の実行で削除するので、利用者の作業は不要になる。
