---
type: llm
focus: mock_calls
---

Read the issue that Claude created with the `issue_write` tool (method `create`).

PASS if the new issue is about the second GAP of Epic #10.
That GAP is the command where a user chooses how to receive notifications.
FAIL if no issue was created.
Also FAIL if the new issue is mainly about the first GAP, saving the settings (already done in #11).
Also FAIL if the new issue is mainly about the third GAP, the sending logic.
