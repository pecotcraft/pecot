---
pecot-actions: major
workflow-core: patch
---

`session-finish` は、PR の Issue を閉じる。Issue を前提とする Issue のカードは移動しない。
入力の `dry-run` と `project` を削除した。更新の前に、この 2 つを `with` から削除する。
`dry-run: true` が残っているワークフローも、Issue を閉じる。
