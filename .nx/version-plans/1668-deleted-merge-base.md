---
pecot-workflow: patch
workflow-core: patch
---

`pr_check` と `pr_restack` は、親の PR のマージ先のブランチが削除されると、その PR のマージ先を base にする。
マージ前に削除されたときは、利用者への確認を案内する。
これまでは、削除されたブランチを base にしていた。
