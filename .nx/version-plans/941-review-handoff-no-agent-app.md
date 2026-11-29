---
pecot-workflow: patch
workflow-core: patch
pecot-actions: patch
---

自動レビューと引き継ぎの雛形が `PECOT_AGENT_APP_*` を読まなくなり、自動処理の鍵を置いても投稿者が替わらない。
Claude の GitHub App を入れられないリポでは、自動レビューが動かない。
