---
pecot-visual: major
---

`slide_sync` から、引数 `theme`・`node_modules_only` と、テーマを参照する形への移行を削除する。
テーマを参照していないプロジェクトは、`package.json` の依存と `slides.md` の `theme` にテーマを書く。
同じ名前のレイアウトは、プロジェクトのものが優先される。
