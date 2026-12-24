---
pecot-tools: patch
---

`aws_sqs_list_queues` が、1,001 件目以降のキューの URL も返すようにする。
これまでは、先頭の 1,000 件だけを返し、続きがあるときも `nextToken` を返さなかった。
出力が 256 KiB を超えるときは、`max_items` と `starting_token` を指定して分割する。
