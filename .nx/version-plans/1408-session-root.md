---
pecot-workflow: patch
---

Claude Code を Git リポジトリのサブディレクトリで起動しても、MCP サーバのツールが、リポジトリのルートにあるプロジェクトの設定を読むようにする。
これまでは、`directory` を省略すると、サブディレクトリの下だけで設定を探し、`project_list` が 0 件を返していた。
