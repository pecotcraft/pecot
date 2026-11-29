---
pecot-actions: patch
---

auto-gate・auto-finish の action が、プロジェクトの設定を選べないときに止まらず、Issue に結果のコメントを書くようにした。
コメントは `setup-missing` で、原因と直し方を書き、起動ラベルを外す。
