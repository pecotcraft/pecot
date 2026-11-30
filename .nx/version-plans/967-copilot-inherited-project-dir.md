---
pecot-workflow: patch
---

GitHub Copilot CLI が起動した MCP サーバは、シェルから継いだ `CLAUDE_PROJECT_DIR` を使わなくなった。
`directory` を省いた呼び出しは、`COPILOT_SESSION_CWD` のリポで動く。
