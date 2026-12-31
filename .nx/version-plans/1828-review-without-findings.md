---
pecot-workflow: patch
pecot-actions: patch
workflow-core: patch
---

自動レビューが指摘の一覧を投稿せずに終了すると、review-finish の action が PR にコメントする。
w-pr-review は、PR の差分の一部しか読めないときも、読んでいないファイルを記載した指摘の一覧を投稿する。
