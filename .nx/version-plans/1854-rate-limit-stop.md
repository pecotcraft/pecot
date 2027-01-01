---
pecot-actions: patch
workflow-core: patch
---

tracker-sync と github-ops は、GitHub のレート制限のエラーを受信すると、残りの要求を送信せずに step を失敗にする。
レート制限の残りが 0 のときも、ほかの要求を送信せずに失敗する。再実行できる時刻は `error:` の行に出力する。
画像の添付の途中でレート制限のエラーになっても、`pr-attach` の job を再実行すると、残りの画像だけを添付する。
