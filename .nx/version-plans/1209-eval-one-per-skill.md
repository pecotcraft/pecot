---
pecot-workflow: patch
pecot-visual: patch
pecot-tools: patch
pecot-coordinator: patch
---

開発用の `test-features-eval` が、変わったスキルの `@eval` だけを 1 度実行する。
計画のシナリオを eval で判定させる記述を、計画の雛形・参照・レビューから削除した。
c-start は、着手のカードを出してから答えが届くまでに Ready でなくなった Issue には、スレッドを立てない。
v-evidence は、見た目を聞くカードを出すターンの返信に、xlsx のパス・項目数・除外した画像を記載する。
PR の雛形から、@eval の score と閾値を載せる記述を削除した。
