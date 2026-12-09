---
pecot-coordinator: patch
---

c-start と c-patrol は、スキルを使うターンのたびに Step 1 からボード・チャット・PR・スレッドを読み直して判断する。
c-start はカードを出す前にブランチ・開いた PR・スレッドを読み、c-patrol はスレッドの状態にかかわらず開いた PR の `mergeable_state` を読む。
