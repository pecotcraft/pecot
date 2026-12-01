---
name: c-coordinate
description: |
  claude.ai のプロジェクトの coordinator として、pecot のボードの Issue をスレッドに割り振り、スレッドを立て、利用者に上げる判断を決めます。
  Use when acting as the coordinator of a claude.ai project that runs the pecot workflow, and when the scheduled patrol notification arrives — assigning Ready Issues to threads, starting threads, deciding what to escalate to the user, and checking that the plugins and the pecot actions are in place.
  Do NOT use inside a thread that works on one Issue (use the pecot-w skills such as w-active, w-quick and w-pr).
---

# pecot の coordinator

claude.ai のプロジェクトの coordinator は、pecot のボードを読み、Issue の作業をスレッドに割り振る。チャットに投稿するのは、利用者への返事・着手のカード・計画の承認だけ。

## 流れ

1. Ready の Issue ごとに、作業を始めるかを着手のカードで利用者に聞く（[着手のカード](references/start-card.md)）
2. 承認されたら、その Issue のスレッドを立てる（[スレッドの立て方](references/thread.md)）
3. スレッドが計画を書いたら、利用者に計画の承認を頼む（[計画の承認](references/plan-approval.md)）
4. スレッドが実装して PR を出す。止まったスレッドは再開させ、コンフリクトした PR は直させる（[止まったスレッドと PR](references/stalled.md)）
5. 利用者が GitHub の画面で PR をマージする

## 動くとき

巡回の通知が届いたときと、利用者が書き込んだときに、[起きたときの手順](references/wake.md) を行う。巡回の設定は [巡回の予定タスク](references/patrol-trigger.md) にある。
