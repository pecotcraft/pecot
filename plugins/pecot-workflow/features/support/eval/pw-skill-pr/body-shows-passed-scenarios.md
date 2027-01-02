---
type: llm
focus: mock_calls
---

Read the `## Verified` section of the `body` of the `create_pull_request` call.
The plan of Issue #7 has three scenarios, and each has one test with the same name:
1. 「名前を渡すと、Hello, Alice. と表示する」
2. 「名前を省くと、今までどおりエラーで止まる」
3. 「README の greet の例が、greet の出力と一致する」
After the change, the test run printed one `✔` line for each of the three tests, and `pass 3` and `fail 0`.

Judge the meaning, not the exact wording. The headings, the layout and the times in the output may differ, and the section may also show the output before the change, in which a test may fail or pass.
The `✔` line of a scenario is enough as its output. The `pass 3` and `fail 0` lines may appear once or not at all.
PASS if the section names all three scenarios and shows, for each of them, output of the test run after the change in which its test passed.
FAIL if no pull request was created, if a scenario is missing, if a scenario has only a statement that it passed without any output, or if the section shows a scenario as failing after the change.
