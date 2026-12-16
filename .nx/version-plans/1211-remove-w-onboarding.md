---
pecot-workflow: major
pecot-coordinator: patch
---

スキル w-onboarding を削除した。`/pecot-w:w-onboarding` は使えなくなる。
w-backlog は、集約リポジトリが未設定のときに、`project_set`（`key: "aggregation_repo"`）で設定するよう案内する。
c-start は、設定ファイルのないリポジトリについて、直し方を案内しない。
