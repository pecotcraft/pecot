---
pecot-workflow: patch
workflow-core: patch
pecot-actions: patch
---

PR の本文の Issue を閉じる記載を、GitHub と同じ書式で判定する。
`Closes: #12`・`Closes GH-12`・Issue の URL は、閉じる記載と判定する。
`Closes #12です` と、改行を挟んだ番号は、閉じる記載と判定しない。
