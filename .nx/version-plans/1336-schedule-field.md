---
pecot-actions: patch
pecot-workflow: minor
---

`workflow_install` での更新は、`pecot-board-sync.yml` の `schedule` の設定を引き継ぐ。
設定済みなら、最初の更新だけは、消した行として返された `schedule` を、
`pecot-board-sync:schedule` の `:begin` と `:end` の間に設定し直す。
