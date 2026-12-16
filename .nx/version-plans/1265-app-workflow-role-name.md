---
pecot-workflow: patch
workflow-core: patch
---

`app_create` の App の既定の名前を `pecot-workflow-<owner>` に、鍵の名前を `PECOT_WORKFLOW_APP_*` に変更する。
前の版の `PECOT_APP_*` の鍵は読まず、登録済みとしても扱わない。
