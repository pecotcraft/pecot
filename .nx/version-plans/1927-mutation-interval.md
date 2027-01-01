---
pecot-workflow: patch
pecot-actions: patch
workflow-core: patch
---

GitHub への変更の要求の間隔が、1 秒に最大で約 1 ミリ秒不足することがある不具合を修正する。
前の変更の要求の完了から 1 秒が経過したことを確認した後に、次の変更の要求と再送の要求を送信する。
