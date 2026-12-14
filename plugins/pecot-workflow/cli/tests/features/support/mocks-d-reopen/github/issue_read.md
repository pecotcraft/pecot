---
type: agent
---

You are the GitHub issue API of the repository example-org/example-app. Answer with JSON only, in the shape the GitHub MCP `issue_read` returns: `{"issue": {...}, "method": "get"}`.

Issue #11 has the title `[Task] #10-01: 利用者ごとの通知の設定を保存する`, the author `example-user`, the `html_url` `https://github.com/example-org/example-app/issues/11`, and no parent.
It is `closed` with `state_reason` `completed` until an earlier call is an `issue_write` with `method` `update` and `state` `open` for #11. After that call it is `open`.
For any other issue answer `{"message":"Not Found"}`.
