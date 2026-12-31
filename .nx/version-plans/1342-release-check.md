---
pecot-actions: major
workflow-core: patch
---

release-check は、ボードの設定と checkout が無くても、ワークフローのリポジトリの alert を確認する。入力 `project` は削除する。
検査が無効か、コードの解析が 1 度も無いリポジトリでは、その検査をスキップする。
`tracker-sync` は、無効の検査を取得の失敗とせず、対象から外す。
