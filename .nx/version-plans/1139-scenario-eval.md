---
pecot-workflow: minor
---

実行の target の名前を、`test-cuj`・`test-eval` から `test-features-system` に改めた。
エージェントの判断で Then が決まる Scenario には `@eval` のタグを付け、複数回の実行の score を閾値と比べて判定するようにした。
計画のレビューは、この判定になっていない Scenario を指摘する。
