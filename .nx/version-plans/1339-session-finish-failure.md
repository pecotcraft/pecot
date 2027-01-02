---
pecot-actions: major
---

`session-finish` は、GitHub のエラーで閉じられない Issue があると、step を失敗にする。
リポジトリに無い番号には、閉じる要求を送信せず、ログに `not found` と出力する。
