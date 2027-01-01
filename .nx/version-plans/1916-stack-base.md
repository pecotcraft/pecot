---
pecot-workflow: patch
workflow-core: patch
---

`pr_restack` は、スタックし直しで未マージの commit が失われるとき、ブランチを変更せずに、利用者への確認を案内する。
マージコミットだけにある変更が失われるときは、push せずに停止する。
