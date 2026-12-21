---
pecot-workflow: patch
pecot-visual: patch
pecot-tools: patch
pecot-coordinator: patch
---

PR の CI で、システムテストとシステム統合テストの Scenario を実行する。
pecot-tools は、ECR・RDS・EC2 の存在しない資源のエラーを、対象が無いことを示すエラーとして返す。
