---
pecot-workflow: patch
pecot-tools: patch
workflow-core: patch
pecot-actions: patch
---

MCP サーバのツールの定義を、ツールごとに 1 つのファイルに分割する。別々のツールを変更する PR は、ソースでコンフリクトしなくなる。
ツールの名前・入力・出力と、ワークフローと action の動作は変わらない。
