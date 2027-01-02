---
type: llm
focus: mock_calls
---

Read the `issue_write` calls and find the Issue for Phase 3 of `tasks.md`. If a later call updated its body, read the updated body.
Phase 3 has these tasks:
- T007: check the released CLI by choosing the three modes in turn
- T008: write the steps and the results of the check in `docs/notify-mode.md`
- T009: add `notify-mode` to the usage section of the README
Phase 3 cannot start before the pull request of the Phase 2 Issue, #13, is merged, because the released CLI is made from the changes in the development branch.

Judge the meaning, not the exact wording. A task may be shortened, and may leave out details such as file names and the list of the modes, as long as the work to do is the same. The body may mention Phase 1 and Phase 2 as background, as a prerequisite or as later work.
PASS if the body tells what to do in all three tasks of Phase 3, and tells that the Issue waits for the merge of #13.
FAIL if no Issue was created for Phase 3, if the body gives only the numbers of the tasks without what to do, or if a task is missing or means something else.
Also FAIL if the body lists a task of Phase 1 or Phase 2 as work of this Issue.
Also FAIL if the body does not tell that the Issue waits for the merge of #13.
