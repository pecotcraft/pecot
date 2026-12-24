---
pecot-workflow: major
workflow-core: patch
pecot-actions: patch
---

MCP ツール `board_show` の名前を `issue_judge` に変更し、入力 `json` と `repo` を削除する。
旧名は呼び出せず、`json` と `repo` の指定は `invalid-input` で失敗する。
許可の一覧の `board_show` は `issue_judge` に変更する。
