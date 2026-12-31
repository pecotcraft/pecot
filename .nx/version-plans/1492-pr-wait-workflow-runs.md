---
pecot-workflow: patch
---

`pr_wait` は、GitHub Actions のすべての実行が完了してから、CI の成功を返す。
開始に失敗したワークフローは CI の失敗とし、名前を `workflows_failed_to_start` で返す。
