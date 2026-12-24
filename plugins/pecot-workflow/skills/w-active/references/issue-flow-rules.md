# Issue/PR フロー基本ルール

Step 1 の着手前の確認と、Step 7 の計画で変更するリポを決めるときに読む。

## セッションスコープ（着手前の条件）

1 つの worktree で、1 つのリポの 1 つの Issue を作業する。並行する作業は別の worktree で行う。

- 作業中の Issue は、git の remote のリポと、ブランチ名の末尾の `/<番号>` で決まる。どちらかが無ければ、作業中の Issue は無い。pecot-workflow の `session_show` で確かめる
- 着手の前に `git status` を確かめ、前の Issue の差分があれば commit・stash・破棄で clean にする
- セッションのディレクトリが Issue のリポでないときは、Issue のリポの clone で作業する。以降の pecot-workflow のツールには、`directory` でその clone を渡す

## 変更対象のリポジトリ限定（越境ガード）

変更するファイルは、作業中の worktree の remote のリポの中に限る。ほかのリポの変更が要るときは、次のとおりにする。

1. 変更の内容を unified diff で書き、`.pecot/work/<Issue番号>/<slug>.patch` に保存する。そのリポの作業ツリーは編集しない
2. そのリポへの起票を利用者に提案する

利用者が明示して指示したときだけ、そのリポの worktree に移って作業する。
