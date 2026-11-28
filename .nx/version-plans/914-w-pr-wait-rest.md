---
pecot-workflow: patch
---

w-pr の CI とマージの待ち受けが、GraphQL でなく REST で PR を読む。クラウドのスレッドでも待ち受けが動く。
merge queue にいた時間が待ちの間隔より短くても、queue から外れたことを拾う。
