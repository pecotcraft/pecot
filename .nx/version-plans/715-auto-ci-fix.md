---
pecot-workflow: minor
workflow-core: minor
pecot-actions: minor
---

自動処理が作った PR の CI が落ちると、雛形 `pecot-auto.yml` が `workflow_run` で起動するようにした。
スキル w-auto の `ci-fix` が、同じブランチで直して push する。
CI を直す回数が上限に達したときの結果のコメントに、落ちている CI の名前と実行の記録の URL を書くようにした。
