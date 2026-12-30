---
pecot-actions: patch
workflow-core: patch
---

board-sync と session-finish の action は、GitHub への変更の要求の間隔を 1 秒以上にし、要求を 1 件ずつ順番に送信する。
並列に送信していた Issue の読み取りも、1 件ずつに変更する。
