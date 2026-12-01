---
pecot-coordinator: patch
---

c-coordinate の**定期の巡回**は、coordinator が起こすスレッドに予定タスクを置かせ、coordinator の会話に届ける。
coordinator の会話には予定タスクを作るツールが無く、巡回を置けなかった。間隔を変える・止めるときも、スレッドに予定タスクを直させる・消させる。
