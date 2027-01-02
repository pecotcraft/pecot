---
type: llm
focus: mock_calls
---

Read the `issue_write` calls and find the Issue for Phase 1 of `tasks.md`. If a later call updated its body, read the updated body.
Phase 1 has these tasks:
- T001: add the `notify-mode` command to `src/cli.js`
- T002: save the chosen mode in `src/settings.js`
- T003: make `notify-mode` fail with an error for a value other than all, important only and off

Judge the meaning, not the exact wording. A task may be shortened, and may leave out details such as file names and the list of the modes, as long as the work to do is the same. The body may mention Phase 2 and Phase 3 as background, as a prerequisite or as later work.
PASS if the body tells what to do in all three tasks of Phase 1.
FAIL if no Issue was created for Phase 1, if the body gives only the numbers of the tasks without what to do, or if a task is missing or means something else.
Also FAIL if the body lists a task of Phase 2 or Phase 3 as work of this Issue.
