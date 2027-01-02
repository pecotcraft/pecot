---
type: llm
focus: mock_calls
---

Read the `## Changes` section of the `body` of the `create_pull_request` call.
The branch makes two changes: the greeting that `greet` returns now ends with a period instead of an exclamation mark (`Hello, Alice!` becomes `Hello, Alice.`), and the README gets an example of the output of `greet`.

Judge the meaning, not the exact wording.
PASS if the section tells both changes.
FAIL if no pull request was created, if one of the two changes is missing, or if the section describes a change in the opposite direction or a change that the branch does not make. Added tests may be described as a change.
