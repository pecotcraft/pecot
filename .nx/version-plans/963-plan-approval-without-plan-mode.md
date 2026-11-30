---
pecot-workflow: minor
pecot-coordinator: patch
---

w-active・w-quick は、計画の承認をプランモードで取らず、Issue に投稿した計画への利用者の答えで取る。
承認を待つ間はカードを `Needs Attention` にして実装に触れない。ExitPlanMode の後のフックを外した。
