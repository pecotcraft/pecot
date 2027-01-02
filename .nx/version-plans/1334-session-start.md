---
pecot-workflow: patch
workflow-core: patch
---

`session_start` は、記録の保存かディレクトリの作成に失敗すると、成功ではなく失敗を返す。
別のリポジトリの clone と、`origin/main` のように remote の名前が付いた `base` を拒否する。入力の `title` は削除した。
