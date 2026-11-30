---
pecot-workflow: minor
workflow-core: minor
pecot-actions: patch
---

pecot-workflow のすべての MCP ツールが入力 `directory` を受け、渡した Git リポジトリのルートで動くようになった。
セッションのディレクトリが Git リポジトリの外のときは、`directory` を省くと、渡すよう案内する `session-directory-unresolved` の失敗を返す。
そのときは、セッションのディレクトリの直下の Git リポジトリを、サーバの instructions と失敗の案内に `directory` の候補として並べる。
