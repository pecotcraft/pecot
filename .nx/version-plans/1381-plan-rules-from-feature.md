---
pecot-workflow: patch
---

w-active と w-quick は、計画を作成する前に、変更する機能の `.feature` の `Rule:` の文を読む。計画の Rule の見出しは、番号の後ろに区分（新規・変更・廃止）と Rule の文を記載し、「変更」には変更前の文を並べる。w-plan-reviewer は、計画の Rule の区分と文を `.feature` と比べて指摘する。
