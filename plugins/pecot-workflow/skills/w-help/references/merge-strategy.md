# マージ方法の使い分け

PR のマージ方法の質問へ回答するときと、develop → release の PR をマージするときに読む。

マージ方法は、ブランチモードで決まる。リポのブランチモードは、pecot-workflow の MCP ツール `project_get` を `key` を省いて呼んだ結果で判定する。
`repositories` のうち対象リポの要素で、`develop_branch` と `release_branch` を比べる。
異なれば2ブランチ、同じ（両方 `main`）なら単一ブランチになる。
表の `session_finish` は pecot-workflow の MCP ツール、`merge_pull_request` は GitHub の公式の MCP のツールの名前。feature PR のマージは GitHub の画面で行う。

## 2ブランチモード（develop ≠ release）

| マージ対象 | method | コマンド・ツール | 理由 |
|-----------|--------|---------|------|
| feature → develop ブランチ | squash | GitHub の画面でのマージ（片付けは w-pr の待ち受けが `session_finish` で行う） | コミット履歴を整理 |
| develop ブランチ → release ブランチ | merge | `pr_check`（`merge`）に通してから `merge_pull_request` | merge-base 追跡を維持 |

squash merge は git の merge-base を正しく更新せず、差分が正しく表示されなくなる。
develop → release は regular merge で、merge-base を維持する。

## 単一ブランチモード（develop == release / trunk-based）

| マージ対象 | method | コマンド | 理由 |
|-----------|--------|---------|------|
| feature → main | squash | GitHub の画面でのマージ（片付けは w-pr の待ち受けが `session_finish` で行う） | コミット履歴を整理 |

単一ブランチモードの PR は feature → main だけで、`develop → main` の中間 PR は無い。リリースは `main` 上で直接行う。
