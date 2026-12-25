---
pecot-workflow: patch
workflow-core: patch
pecot-actions: patch
---

MCP ツール `pr_check` から、PR をマージする前の確認（`method: merge`）と、stash が残っているかの確認を削除する。
`pr_check` は、PR の作成（`create`）と変更（`update`）の前だけに呼び出す。
