---
pecot-workflow: patch
pecot-actions: patch
workflow-core: patch
---

GitHub の一時的なエラーか接続の失敗で要求が失敗すると、1 秒・4 秒・9 秒待って最大 3 回再送する。
Issue・コメント・ブランチの作成などでは、再送の前に GitHub を読み取り、変更が完了していれば再送しない。
