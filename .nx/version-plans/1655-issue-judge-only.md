---
pecot-workflow: major
---

`issue_judge` は **Issue に着手できるかの判定だけ** を返す。`board`・`lanes`・`mismatches` を削除する。
情報が足りない Issue には、追加する読み取りを案内する。w-active は、それを読み取って判定し直す。
