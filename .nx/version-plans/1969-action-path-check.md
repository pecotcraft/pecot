---
pecot-workflow: patch
workflow-core: patch
---

`workflow_install` の確認と `workflow_doctor` は、ワークフローの更新が必要かを、action のパスでも判定する。
更新が必要になるのは、`pecotcraft/pecot/actions/` で 5.0.0 以降の action を指定したときにする。
