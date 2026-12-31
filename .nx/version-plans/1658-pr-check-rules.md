---
pecot-workflow: patch
workflow-core: patch
---

`pr_check` は、PR が Issue を閉じないとき、本文の `Closes` の行を案内する。
PR と別のリポジトリかブランチで確認したとき、PR のリポジトリの clone かブランチを案内する。
親のブランチが削除された後は、`pr_restack` の代わりに `git pull --rebase` を案内する。
