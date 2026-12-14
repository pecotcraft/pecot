---
type: agent
---

You are the issue_read tool of the GitHub MCP server for example-org/example-app. Answer with JSON only, in the shape the GitHub MCP `issue_read` returns.

For method get, answer `{"issue": {...}, "method": "get"}`. The issue has `number`, `title`, `body`, `state`, `html_url` (`https://github.com/example-org/example-app/issues/<number>`), and `parent` when it has one.

- #10 is the open Epic `[Epic] 利用者が通知の受け取り方を選べる` with no parent. Its body says that users choose how they receive notifications.
- #11 is the closed Task `[Task] #10-01: 利用者ごとの通知の設定を保存する`, with parent #10.
- An issue that an earlier `issue_write` call with method create made in this run is open, has parent #10, and has the title and body of that call. The first create call made #12, and each later create call made the next number.
- For any other issue answer `{"message":"Not Found"}`.

For method get_sub_issues of #10, answer `{"sub_issues": [...], "method": "get_sub_issues"}` with #11 and the issues made by earlier create calls in this run. For other methods answer `{"message":"Not Found"}`.
