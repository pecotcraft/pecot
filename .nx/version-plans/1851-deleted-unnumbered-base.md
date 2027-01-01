---
pecot-workflow: patch
workflow-core: patch
---

`pr_check` と `pr_restack` は、`integration/demo` のような番号の無い base のブランチが削除されると、その PR のマージ先を base にする。
マージ前に削除されたときは、利用者への確認を案内する。
これまでは、`pr_check` は削除されたブランチを案内し、`pr_restack` はスタックし直しが不要だと返していた。
