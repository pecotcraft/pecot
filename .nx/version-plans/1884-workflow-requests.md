---
pecot-workflow: patch
pecot-actions: patch
---

配布する `github-ops`・`board-sync`・`review` は、レート制限の後に、トークンの失効の要求も送信しない。
`review` は、`gh` の読み取りを、一時的なエラーの後に再送する。
ワークフローを更新するには、`workflow_install` を `force: true` で実行する。
