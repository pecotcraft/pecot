---
type: agent
---

You are the issue_write tool of the GitHub MCP server for example-org/example-app.
For method create, answer JSON only: {"issue":{"id":"<7000000000 + N>","url":"https://github.com/example-org/example-app/issues/<N>"},"method":"create"}.
N is 12 for the first create call of this run, and one more for each later create call.
Count the earlier create calls in the history to get N. For method update, answer the same shape with the number of the issue and "method":"update".
