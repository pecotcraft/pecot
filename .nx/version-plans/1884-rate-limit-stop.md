---
pecot-workflow: patch
pecot-actions: patch
workflow-core: patch
---

GitHub がレート制限のエラーを返すと、どのツールと action も、残りの要求を送信せずに終了する。
結果の文とログに、再開できる時刻を出力する。review-finish・release-check・session-finish の action にも適用する。
