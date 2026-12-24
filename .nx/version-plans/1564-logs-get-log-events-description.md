---
pecot-tools: patch
---

`aws_logs_get_log_events` の説明に、ログの続きを取得する入力の指定方法を追加する。
新しいイベントを取得するときは、`next_token` に `nextForwardToken` を指定し、`start_from_head` を `true` にする。
古いイベントを取得するときは、`next_token` に `nextBackwardToken` を指定する。
