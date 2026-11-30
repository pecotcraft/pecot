---
pecot-workflow: major
pecot-actions: major
pecot-coordinator: minor
workflow-core: patch
---

ラベル起動の自動処理を消した。**w-auto**・**`pecot-auto.yml`**・auto の 3 つの action が無くなる。
`workflow_install`・`workflow_doctor` は **`name: "auto"`** を受け付けない。
c-coordinate は、頼まれると**定期の巡回**を置き、Issue を起動するかを決定のカードで聞く。
