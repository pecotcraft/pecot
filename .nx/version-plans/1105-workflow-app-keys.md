---
pecot-actions: major
pecot-workflow: major
workflow-core: patch
---

github-ops とボードの同期は、GitHub App の鍵を `PECOT_WORKFLOW_APP_*` の 1 組から読む。
`PECOT_AGENT_APP_*`・`PECOT_BOARD_SYNC_APP_*` は読まないので、ワークフローの更新の前に新しい名前で登録する。
