---
pecot-workflow: major
workflow-core: minor
pecot-actions: minor
---

`issue_check`・`issue_comment_check`・`pr_check` は本文を雛形と照合しなくなった。
引数 `template`・`template_text`・`screenshot` を削除し、指定するとエラーになる。
review-finish の action も作成したコメントを照合しなくなった。
