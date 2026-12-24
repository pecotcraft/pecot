---
pecot-tools: patch
---

Athena に存在しないクエリの ID を指定した失敗の `kind` を、`other` から `resource-not-found` に変更する。
対象は `aws_athena_get_query_execution` と `aws_athena_get_query_results`。
