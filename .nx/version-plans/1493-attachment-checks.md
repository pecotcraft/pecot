---
pecot-workflow: patch
workflow-core: patch
---

`pr_attachment_create` は、添付できない画像・本文に参照の無い画像・存在しない PR を、画像の送信の前に確認する。
確認でエラーがあると、画像を 1 件も送信せず、理由を返す。
