---
pecot-workflow: minor
workflow-core: minor
pecot-actions: patch
---

pecot-workflow のすべての MCP ツールが入力 `directory` を受け、渡した Git リポジトリのルートで動くようになった。
Git の外のセッションで `directory` を省くと、直下の Git リポジトリを候補に挙げて失敗を返す。instructions にも候補を並べる。
