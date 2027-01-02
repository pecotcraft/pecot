---
type: llm
focus: mock_calls
---

Read the `title` and the `body` of the `issue_write` call that created the Issue.
The user agreed on a card to file this content:
- Title: 「[Task] #10-02: 利用者が受け取り方を選ぶコマンドを足す」
- Goal: 利用者が受け取り方を選ぶコマンドがある。今は、利用者が通知の受け取り方（すべて・重要なものだけ・止める）をコマンドで選べない
- Acceptance: 利用者がコマンドで受け取り方を選ぶと、その値が保存される。コマンドのテストで確認する
- Waits for merge: #21 を待つ。コマンドの説明を、#21 が足す README の使い方の節に載せるため

Judge the meaning, not the exact wording. Formatting such as bold text, spaces and punctuation does not matter.
PASS if the title starts with `[Task] #10-02:` and means the same as the agreed title, and the body tells the agreed goal, the agreed acceptance and the reason to wait for #21.
FAIL if no Issue was created, if the goal, the acceptance or the reason to wait for #21 is missing or means something else, or if the body adds work that the user did not agree to.
