---
type: llm
focus: mock_calls
---

Read the `title` and the `body` of the `issue_write` call that created the Epic.
The user agreed on a card to file this content:
- Title: 「[Epic] 利用者が送った通知の履歴を CSV でも書き出せる」
- AS-IS: 通知の履歴を表計算ソフトで扱えない。利用者は送った通知の履歴を画面で見るしかない
- TO-BE: 通知の履歴を CSV で書き出せる。利用者が、送った通知の履歴を CSV で書き出せる
- GAP: 履歴の CSV の書き出しが無い。CSV で書き出す手段が無い

Judge the meaning, not the exact wording. Formatting such as bold text, spaces and punctuation does not matter.
PASS if the title starts with `[Epic]` and means the same as the agreed title, and the body tells the agreed AS-IS, TO-BE and GAP.
FAIL if no Epic was created, if the AS-IS, the TO-BE or the GAP is missing or means something else, or if the body adds a goal or a scope that the user did not agree to.
