---
pecot-workflow: patch
workflow-core: patch
---

MCP ツール `pr_check` は、親の PR がマージ済みのときに、開発ブランチではなく親の PR のマージ先を PR の base として確認する。
スタック先の Issue の無い記録では、`.pecot-base` の記録のブランチを PR の base として確認する。
