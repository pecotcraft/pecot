---
pecot-tools: patch
pecot-workflow: patch
pecot-visual: patch
---

MCP サーバの npm パッケージに依存のパッケージを同梱し、公開した時点のバージョンの依存をインストールする。
pecot-tools と pecot-workflow のリリースも、依存に high 以上の脆弱性があると中止する。
