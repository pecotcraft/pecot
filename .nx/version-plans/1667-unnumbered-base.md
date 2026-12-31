---
pecot-workflow: patch
workflow-core: patch
---

`integration/demo` のようなブランチから作業を始めると、`pr_restack` と `session_show` は、そのブランチを base にする。
これまでは、開発ブランチを base にしていた。
`pr_check` も、このブランチのスタックし直しに `pr_restack` を案内する。
