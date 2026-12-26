---
pecot-actions: major
workflow-core: patch
---

board-sync の action から、入力 `dry-run` を削除する。
`dry-run: true` を指定したワークフローは、ボードを変更し、Archived の 20 件を超えるカードも削除する。
board-sync を呼び出すワークフローの `with` から、`dry-run` を削除する。
