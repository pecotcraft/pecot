---
pecot-workflow: patch
---

`branch_check` は、前提の Issue が Pending の列にあると、PR がレビュー中でも、作業を開始できない理由を返す。
前提の PR のブランチから開始するときは、前提のカードの読み取りの結果を `reads.project_items` に指定する。
