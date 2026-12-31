---
pecot-workflow: minor
---

w-pr は、自動レビューが完了していないときと、差分を読んでいないファイルがあるときに、利用者に報告してマージを待つ。
`pr_wait` に、失敗しても待ちを続ける CI のチェックを指定する入力 `allowed_failures` を追加する。
