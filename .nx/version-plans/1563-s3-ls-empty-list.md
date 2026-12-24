---
pecot-tools: patch
---

`aws_s3_ls` は、プレフィックスに一致するオブジェクトがバケットに無いとき、空の `lines` を返す。
これまでは、`kind` が `other` の失敗を返していた。
