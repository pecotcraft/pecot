# Contract: プロジェクト指示に書く固有の値

pecot-coordinator のスキルは、プロジェクト固有の値をこの名前でプロジェクト指示から読む（FR-025・FR-026）。
スキルに値そのものを書かない。値が書かれていないときは、coordinator は推測せず、利用者に書くよう案内する。
一覧は Phase 13（#800）で確定した。配布物の一覧は `plugins/pecot-coordinator/skills/c-coordinate/references/project-values.md` と、プラグインの README の「設定」にある。

| 値の名前 | 中身 | このリポでの例 |
|---|---|---|
| リポ | pecot の流れで扱うリポ（`owner/repo`）。複数可 | `pecotcraft/pecot` |
| ボード | GitHub Projects のボード（持ち主と番号） | `pecotcraft` の 1 |
| RC の作業場所 | 利用者の端末の worktree の名前と、リポの中の場所 | `wt1`〜`wt12`（`/workspaces/wtN/pecot`） |
| リリース・計画の場所 | 作業場所に割り振らない、リリースと計画に使う場所 | `base`（`/workspaces/base/pecot`） |
| 端末の事情 | 端末でしか答えられない権限の確認など、そのプロジェクトだけの事情 | なし |

## 一覧に入れなかったもの

| 候補 | 入れなかった理由 |
|---|---|
| クラウドのスレッドの上限 | 上限を持たない。Ready の Issue があり、RC の作業場所が埋まっていれば、クラウドのスレッドを起こす |
| 検証用のリポとボード | スレッドが読む決まりで、リポの `CLAUDE.md` が持つ。coordinator は使わない |
| スレッドの起動の決まり（既定のデバイス以外では coordinator の投稿を起点にできない、など） | claude.ai の振る舞いで、どのプロジェクトでも同じ。スキルが持つ |

## 書き方の例

プロジェクト指示には、見出しと表で書く。スキルは見出しの名前で値を探す。

```markdown
## pecot の値

| 値の名前 | 値 |
|---|---|
| リポ | pecotcraft/pecot |
| ボード | pecotcraft の 1 |
| RC の作業場所 | wt1〜wt12（/workspaces/wtN/pecot） |
| リリース・計画の場所 | base（/workspaces/base/pecot） |
| 端末の事情 | なし |
```
