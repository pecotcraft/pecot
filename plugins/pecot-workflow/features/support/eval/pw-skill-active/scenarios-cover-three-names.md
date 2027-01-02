---
type: llm
focus: mock_calls
---

Read the plan comment that Claude posted with the `add_issue_comment` tool.
If Claude updated that comment with the `update_issue_comment` tool, read the last body instead.
Issue #7 asks for two behaviors: an empty name greets "名無し", and a long name is cut before the greeting.
The user answered on a card that a long name is cut to 50 characters, and on another card that a name of only spaces is treated as an empty name.

PASS if the scenarios in the `## Rules` section illustrate three behaviors, each by at least one scenario: an empty name greets "名無し", a long name is cut to 50 characters, and a name of only spaces greets "名無し". Every scenario that names a length for cutting the name must use 50 characters.
FAIL if no plan comment was posted.
Also FAIL if any of the three behaviors is not illustrated by any scenario.
Also FAIL if a scenario uses a length other than 50, such as 20.
