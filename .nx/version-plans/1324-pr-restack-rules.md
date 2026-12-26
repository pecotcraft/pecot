---
pecot-workflow: patch
workflow-core: patch
pecot-actions: patch
---

MCP ツール `pr_restack` から、入力 `check` と出力の `cause`・`pullRequest` を削除する。
親の PR のマージ先が開発ブランチ以外なら、そのブランチへスタックし直す。
利用者が開始した rebase の途中では、rebase を変更せずに停止する。
