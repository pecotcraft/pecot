---
pecot-workflow: major
pecot-coordinator: patch
---

`/pecot-w:w-quick` を削除する。Issue の無い作業は、大小を問わず `/pecot-w:w-ready` に依頼する。
「直して」の依頼では計画の承認の依頼まで進み、「起票して」の依頼では起票で終了する。
親の Epic はエージェントが判断し、該当が無ければ親の無い Issue を作成する。
