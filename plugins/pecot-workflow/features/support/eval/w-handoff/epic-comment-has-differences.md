---
type: llm
focus: mock_calls
---

Read the comment that Claude posted on Epic #10 with `add_issue_comment`.
The plan of Issue #13 has Rule 1, which writes the column headers on the first line of the CSV, and Rule 2, which filters the rows with `--since`.
The merged pull request #14 writes the column headers, has no `--since`, and adds `src/cache.js`, which the plan does not name. The cache keeps the first read of the history.

PASS if the comment says that `--since` (Rule 2) is not in the merged change, and that `src/cache.js` is a change that the plan does not have.
FAIL if no comment was posted on Epic #10.
Also FAIL if the comment does not say either of the two.
Also FAIL if the comment says that the column headers (Rule 1) are missing.
