---
pecot-workflow: patch
---

添付の 2 つのツールは、GitHub が github-ops の実行を開始しないとき、合計 3 回まで起動する。
3 回とも開始されなければ、3 件の実行の URL を含む失敗を返す。GitHub Enterprise Server での動作は変わらない。
