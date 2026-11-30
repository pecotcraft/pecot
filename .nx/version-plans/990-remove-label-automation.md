---
pecot-workflow: major
pecot-actions: major
workflow-core: patch
---

**ラベル起動の自動処理を消した**。w-auto・auto の 3 つの action・`name: "auto"` が無くなる。
入れているリポは、`.github/workflows/pecot-auto.yml`・起動ラベル・`PECOT_AUTO_` で始まる変数を消す。
消すまでは、起動ラベルを付けると `pecot-auto.yml` が失敗する。
