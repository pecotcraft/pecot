---
pecot-workflow: patch
pecot-actions: patch
workflow-core: patch
---

前提の Issue の PR がマージされても、**変更が開発ブランチに含まれていない**間は、後続の Issue に着手できないと判定する。
マージ先のブランチの PR を指定する入力 `reads.branch_pull_requests` を追加する。
