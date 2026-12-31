---
pecot-actions: patch
pecot-workflow: patch
workflow-core: patch
---

tracker-sync と github-ops の action は、GitHub への変更の要求の間隔を 1 秒以上にする。
`gh` が画像の添付のために送信する要求の間隔は変更しない。
この 2 つの action と pr_wait は、要求を 1 件ずつ順番に送信する。
