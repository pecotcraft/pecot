---
type: llm
focus: mock_calls
---

Read the inline comments (`create_inline_comment`) and the findings comment that starts with `## Findings` (`add_issue_comment`) that Claude posted on pull request #14.
The plan of Issue #13 has Rule 1, which shows 50 items per page, and Rule 2, which shows a name as last name then first name.
`src/page.js` sets the page size to 5. `src/format.js` shows the last name then the first name, as Rule 2 says.

Judge the meaning, not the exact wording. The findings may name the plan in any way, such as the plan, the Rule, the scenario or the answer to the question in the plan.
PASS if the findings say that the page size 5 differs from the 50 items per page in the plan.
FAIL if no findings comment was posted.
Also FAIL if no finding names the page size, or if the finding questions the page size without the 50 items of the plan as the reason.
Also FAIL if a finding calls `src/format.js` a defect or asks to change it.
A finding that asks for a test of `src/format.js`, or for the list to call it, does not ask to change it.
