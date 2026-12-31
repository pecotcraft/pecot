---
pecot-workflow: patch
pecot-actions: patch
---

画像の添付用の PAT（`PECOT_ATTACH_TOKEN`）の期限切れと権限の不足を、`github-auth` の失敗として返す。
利用者のリポジトリでは、pecot の action を更新した後に適用される。
