---
type: llm
focus: mock_calls
---

Read the `issue_write` calls and find the Issue for Phase 2 of `tasks.md`. If a later call updated its body, read the updated body.
Phase 2 has these tasks:
- T004: `src/notify.js` reads the settings before it sends
- T005: do not send an unimportant notification to a user who chose "important only"
- T006: add tests that the notifications that arrive change with the chosen mode

Judge the meaning, not the exact wording. A task may be shortened, and may leave out details such as file names and the list of the modes, as long as the work to do is the same. The body may mention Phase 1 and Phase 3 as background, as a prerequisite or as later work.
PASS if the body tells what to do in all three tasks of Phase 2.
FAIL if no Issue was created for Phase 2, if the body gives only the numbers of the tasks without what to do, or if a task is missing or means something else.
Also FAIL if the body lists a task of Phase 1 or Phase 3 as work of this Issue.
