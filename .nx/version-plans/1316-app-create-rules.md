---
pecot-workflow: patch
---

`app_create` は、組織に secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` だけがあるときも、App を作成せずにエラーを返す。
以前は App を作成し、組織の secret を上書きしていた。
