---
pecot-actions: patch
workflow-core: patch
---

board-sync の action は、GitHub の一時的なエラーか接続の失敗で要求が失敗すると、同じ要求を最大 3 回再送する。
Archived のカードを削除できないと、カードごとに Issue か PR の番号とエラーの内容をログに出力する。
削除の対象のカードがボードから既に削除されていても、step を失敗にしない。
