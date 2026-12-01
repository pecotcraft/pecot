# 計画の承認

- ボードの `pecot-status` が `Active` で、`Status` が `Needs Attention` の Issue は、スレッドが計画の承認を待っている
- `issue_read`（`get_comments`）で、`## Plan` と `## PECOT-Workflow` の 2 つの見出しを持つコメントを探す。複数あれば新しい方を使う
- チャットに、同じ計画のコメントの URL を持つ投稿が無いか、あってもコメントの `updated_at` より前なら、投稿する
  - 次の定型のとおり 1 件の Issue につき 1 つ投稿し、その下に承認のカードを出す

```markdown
### #<Issue の番号>のプランが届いています
**<Issue の題をそのまま>**

- Issue: [#<Issue の番号> を開く](<Issue の URL>)
- Plan: [Plan を開く](<計画のコメントの URL>)

ご確認のうえ、承認をお願いいたします。
```
