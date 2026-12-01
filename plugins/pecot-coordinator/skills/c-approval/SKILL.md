---
name: c-approval
description: |
  claude.ai のプロジェクトの coordinator として、スレッドが計画の承認を待つ Issue ごとに、決まった形の投稿と承認のカードで利用者に承認を頼み、答えをスレッドに送ります。
  Use when acting as the coordinator of a claude.ai project that runs the pecot workflow, right after pecot-c:c-start — asking the user to approve the plan of each Issue whose thread waits for approval, and passing the user's answer to that thread.
  Do NOT use inside a thread that works on one Issue (use the pecot-w skills such as w-active, w-quick and w-pr).
---

# 計画の承認を頼む

**承認を待つ Issue を集める→チャットを読む→計画の承認を頼む→答えをスレッドに送る。**

`pecot-c:c-start` の手順の後に行う。

## 手順

### Step 1: 承認を待つ Issue を集める

`pecot-c:c-start` の Step 1 で読んだボードから、`Active` で `Needs Attention` の Issue を集める。この Issue は、スレッドが計画の承認を待っている。

Issue ごとに `issue_read`（`get_comments`）で、`## Plan` と `## PECOT-Workflow` の 2 つの見出しを持つコメントを探す。複数あれば新しい方を使う。

### Step 2: チャットを読む

`pecot-c:c-start` の Step 2 で読んだチャットを使う。Step 1 で集めた Issue のうち一番古いものの作成時刻より前の投稿まで届いていなければ、`read_project_chat` の cursor で続きを読む。

### Step 3: 計画の承認を頼む

チャットに同じ計画のコメントの URL を持つ投稿が無いか、あってもコメントの `updated_at` より前なら、投稿する。次の定型のとおり 1 件の Issue につき 1 つ投稿し、その下に承認のカードを出す。

```markdown
### #<Issue の番号>のプランが届いています
**<Issue の題をそのまま>**

- Issue: [#<Issue の番号> を開く](<Issue の URL>)
- Plan: [Plan を開く](<計画のコメントの URL>)

ご確認のうえ、承認をお願いいたします。
```

### Step 4: 答えをスレッドに送る

利用者が承認のカードに答えたか、計画への答えを coordinator に書いたら、その答えを添えて、計画を待つスレッドに送る。承認として扱うのは、利用者本人の言葉と選択だけ。
