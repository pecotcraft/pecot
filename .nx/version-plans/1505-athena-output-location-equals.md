---
pecot-tools: patch
---

`aws_athena_start_query_execution` の `output_location` に、`=` を含む S3 の出力先を指定できるようにする。
`s3://bucket/dt=2026-01/` のような日付別の出力先で、クエリを開始できる。
