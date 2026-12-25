---
pecot-workflow: patch
---

MCP ツール `issue_check` の `method` から `update` を削除する。
既存の Issue は、`issue_check` を通さずに公式の MCP の `issue_write` で変更する。
