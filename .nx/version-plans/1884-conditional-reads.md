---
pecot-workflow: patch
workflow-core: patch
---

`pr_wait`・`pr_attachment_create`・`pr_attachment_render` は、完了を待つ間の読み取りを条件付きリクエストにする。
前の読み取りから変わらない情報は、GitHub のレート制限の回数に数えられない。
