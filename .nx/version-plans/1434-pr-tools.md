---
pecot-workflow: minor
workflow-core: minor
pecot-actions: patch
---

w-pr のスクリプト 4 つを、MCP のツール `pr_wait`・`pr_attachment_render`・`pr_attachment_create` に置き換える。
`app_create` は gh を実行せず、REST API で鍵を登録する。Playwright MCP は `file://` の URL を開ける。
