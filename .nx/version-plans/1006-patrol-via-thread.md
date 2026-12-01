---
pecot-coordinator: patch
---

c-coordinate の**定期の巡回**は、coordinator が起こすスレッドに予定タスクを置かせ、coordinator の会話に届ける。
coordinator の会話には予定タスクを作るツールが無く、巡回を置けなかった。止めるときは、coordinator が予定タスクを消す。
