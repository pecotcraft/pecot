---
pecot-actions: patch
pecot-workflow: patch
---

`pecot-board-sync.yml` は、待機中の同期を 100 件まで取り消さず、1 件ずつ実行する。
ワークフローを更新するには、`workflow_install` を `force: true` で実行する。
main 以外にマージする PR がある場合は、マージ先のブランチにも更新を取り込む。
