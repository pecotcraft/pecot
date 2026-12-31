---
pecot-workflow: patch
---

`session_show` は、比較するブランチを確認できない理由を案内し、w-pr はその案内で PR の base を決定する。
`session_show` の `directory` は省略できる。結果から `worktree` と `stack` の `sha` を削除した。
