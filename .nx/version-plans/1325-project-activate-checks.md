---
pecot-workflow: minor
workflow-core: patch
---

`project_activate` は、読み取ったボードが指定と異なると、設定ファイルを変更せずに失敗する。
同じボードの設定ファイルの重複と、読み取れない設定ファイルでも、何も変更せずに失敗する。
