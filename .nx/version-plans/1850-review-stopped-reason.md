---
pecot-actions: patch
workflow-core: patch
---

自動レビューがターンの上限を超えて終了すると、review-finish の action は、上限で停止したことと、上限を変更する方法を PR にコメントする。
指摘の一覧を投稿した後に自動レビューが停止したときは、一覧を投稿した後に停止したことをコメントに記載する。
