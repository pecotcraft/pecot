---
pecot-workflow: patch
---

スレッドでは、Issue に紐づくブランチを push 先の名前 + `/<Issue番号>` で作る。
作業の記録があるのに番号の無いブランチから PR を作ろうとすると、`pr_check` が止める。
