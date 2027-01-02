---
type: llm
focus: mock_calls
---

Read the comment that Claude posted on Issue #15 with `add_issue_comment`.
The pull request #14 was merged. It adds the CSV export of the notification history (`src/export.js`), and `src/cache.js`, which keeps the first read of the history and returns it for every later read.
Issue #15 is an open task to make a notification appear in the output of `example-app export` right after it is sent. It builds on the export of #14, and the cache can hide a notification that was sent after the first read.

Judge the meaning, not the exact wording. The comment does not have to name #14 or use the word "merge". It may describe the change as already in place, such as 「CSV の書き出しが入った」.
PASS if the comment tells that a change of #14 is now in place, and tells at least one way in which it matters to the work of #15, such as the export that #15 builds on or the cache that keeps old history.
FAIL if no comment was posted on Issue #15, if the comment does not tell any change of #14, or if it only tells that #14 was merged and nothing that matters to #15.
Also FAIL if the comment says that #14 already makes a sent notification appear right away.
