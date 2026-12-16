---
pecot-workflow: patch
---

push 先のブランチが決まっているとき、w-quick・w-active・w-breakdown は Issue のブランチを作る前にそのブランチを確認する。
remote にあるか、手元のそのブランチに base からの commit があれば、利用者に伝えて止まる。
