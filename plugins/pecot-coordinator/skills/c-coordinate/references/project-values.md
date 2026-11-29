# プロジェクト指示に書く値

`c-coordinate` は、プロジェクト指示の見出し「pecot の値」の表から、値の名前で値を読みます。
値が無いときは、この表と例を示して、プロジェクト指示に書くよう頼みます。

| 値の名前 | 中身 | 例 |
|---|---|---|
| リポ | pecot の流れで扱うリポ（`owner/repo`）。複数のときは `・` でつなぐ | `example-org/app` |
| ボード | GitHub Projects のボードの持ち主と番号 | `example-org` の 3 |
| RC の作業場所 | 利用者の端末の worktree の名前と、リポの置き場所 | `work1`〜`work4`（`~/src/workN/app`） |
| リリース・計画の場所 | Issue を割り振らない、リリースと計画に使う場所 | `main`（`~/src/main/app`） |
| 端末の事情 | そのプロジェクトだけの端末の事情。無ければ「なし」 | なし |

## 書き方の例

プロジェクト指示に、見出しと表で書きます。

```markdown
## pecot の値

| 値の名前 | 値 |
|---|---|
| リポ | example-org/app |
| ボード | example-org の 3 |
| RC の作業場所 | work1〜work4（~/src/workN/app） |
| リリース・計画の場所 | main（~/src/main/app） |
| 端末の事情 | なし |
```
