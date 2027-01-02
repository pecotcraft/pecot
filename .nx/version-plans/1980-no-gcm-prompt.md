---
pecot-workflow: patch
workflow-core: patch
---

ツールと SessionStart フックの git が、Git Credential Manager の認証の画面を表示しない。
認証の情報が保存されていないと、画面を表示せずに失敗する。
保存するには、端末で `git fetch` を 1 度実行してサインインする。
