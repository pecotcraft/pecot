---
pecot-workflow: patch
---

`issue_check` は、親 Epic の sub-issue を複数のページに分けて渡されると、すべてのページの番号と比べる。
読み取った sub-issue が不足しているときと、親 Epic を読み取っていないときは、必要な読み取りを案内する。
`pecot-lane` の値を指定していない Issue に、親 Epic と同じ値を設定する案内を削除する。
