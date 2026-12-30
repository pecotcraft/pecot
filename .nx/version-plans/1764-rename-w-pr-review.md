---
pecot-workflow: major
---

スキル `w-review` の名前を `w-pr-review` に変更し、`/pecot-w:w-review` を廃止する。
配置済みの `pecot-review.yml` では、更新するまで自動レビューが機能しない。
`workflow_install` を `name: "review"`、`force: true` で実行して更新する。
