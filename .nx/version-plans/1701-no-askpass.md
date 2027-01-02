---
pecot-workflow: patch
workflow-core: patch
---

ツールと SessionStart フックの git が、`GIT_ASKPASS` と `core.askPass` のプログラムを起動しない。
VS Code などの askpass だけで GitHub の認証をしている環境では、`gh auth setup-git` の実行が必要になる。
