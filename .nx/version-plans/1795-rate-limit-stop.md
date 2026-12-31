---
pecot-actions: patch
workflow-core: patch
---

board-sync と session-finish の action は、レート制限のエラーを受信すると、残りの要求を送信せずに step を失敗にする。
停止の原因と、再実行できる時刻をログに出力する。
board-sync は、GraphQL API の残りが 0 のときも、ボードを読み取らずに step を失敗にする。
