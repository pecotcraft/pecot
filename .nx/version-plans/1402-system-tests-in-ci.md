---
pecot-workflow: minor
pecot-actions: minor
pecot-visual: patch
pecot-tools: patch
pecot-coordinator: patch
---

PR の CI で、システムテストとシステム統合テストの Scenario を実行する。
pecot-tools は、ECR・RDS・EC2 の存在しない資源のエラーを、対象が無いことを示すエラーとして返す。
pecot-handoff.yml は、変数 PECOT_HANDOFF_ALLOWED_BOTS に名前を並べた bot の PR も引き継ぐ。
