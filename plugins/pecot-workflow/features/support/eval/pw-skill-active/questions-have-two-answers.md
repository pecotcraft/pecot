---
type: llm
focus: mock_calls
---

Read the `## Questions` section of the plan comment that Claude posted with the `add_issue_comment` tool. Ignore the other sections and the other tool calls.
If Claude updated that comment with the `update_issue_comment` tool, read the last body instead.
The user made two decisions on decision cards:
1. A long name is cut to 50 characters.
2. A name of only spaces is treated as an empty name, so it greets "名無し".

Judge only what the section says was decided. The wording differs from run to run, and that is expected: a short answer under its question, such as 「扱う」 under 「空白だけの名前を、空の名前として扱いますか」, tells the decision as well as a full sentence does. A sentence on what the program does with the name describes the decision. It is not a reason for it.

PASS if the section has both questions, and the answer to each has the same meaning as the decision above.
FAIL if no plan comment was posted.
Also FAIL if a question or its answer is missing.
Also FAIL if an answer means another decision, such as 20 characters, or greeting the spaces as they are.
Also FAIL if the section argues why the user chose an option, such as why 50 characters is better than 20.
