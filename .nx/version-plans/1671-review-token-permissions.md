---
pecot-workflow: patch
pecot-actions: patch
workflow-core: patch
---

自動レビューの Claude Code のトークンから、コードと Issue の書き込みの権限を削除する。
行へのコメントの投稿者は `github-actions[bot]` に変わる。Claude の GitHub App は不要になる。
ワークフローを更新するには、`workflow_install` を `force: true` で実行する。
