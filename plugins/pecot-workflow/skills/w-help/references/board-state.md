# ボードの現在の状態を読む

w-active の Step 1 で、着手できる Issue を調べるときに読む。

pecot-workflow の MCP ツール `board_show` に、公式の MCP で読んだものを `reads` で渡す。

1. ボードの owner と番号を、pecot-workflow の `project_list` で読む
2. `projects_list` で、ボードの欄（`list_project_fields`）を読む
3. `projects_list` で、カード（`list_project_items`）を全ページ読む。`fields` には、`pecot-status`・`Status`・`pecot-lane` の欄の ID を渡す
4. `Ready`・`Blocked` の Issue とその前提を `issue_read`（`get`）で読む
5. `Ready`・`Blocked` の Issue の前提を `issue_dependency_read`（`get_blocked_by`）で読む
