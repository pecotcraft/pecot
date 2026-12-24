# Issue/PR フロー基本ルール

Step 1 の着手前の確認と、Step 7 の計画で変更するリポを決めるときに読む。

## セッションスコープ（着手前の条件）

pecot は **1 WT = 1 セッション = 1 Issue = 1 リポ** を前提に状態を持つ。並行作業は別 WT で行う。

作業中の Issue は次のように特定する。

- git の remote（origin、無ければ最初）のリポと、ブランチ名の末尾の `/<番号>` から特定する
- Issue にリンクされるブランチの名前は、末尾が `/<Issue番号>` になる。名前はスキルの指示で組み、`branch_check` が確かめる
- remote が無い、または末尾が番号でない（`main` など）ときは、作業中の Issue は無い。ボードの Status 列の Active とは別のものになる。詳細は [フラグ一覧](#フラグ一覧) にある。

ツールのガード（この表が最終の基準）は次のとおり。
着手の決まりはブランチを作る前に `branch_check` が確かめる。`session_start` は着手の記録を手元に書くだけで、確かめない。

| 違反 | 検出箇所 | 結果（`problems` の `code` / github-ops の `error.kind`） | 対処 |
|------|----------|----------|----------|
| `base` を省略した場合 | `branch_check` | `required`（`field` は `base`） | 初めは省略して通すので、毎回この行になる。エージェントが `candidates` の値を `base` にして通し直す。`candidates` が無い（開発ブランチが設定に無い）ときは、開発ブランチを利用者に聞いて設定ファイルに追加する |
| `base` がスタック先のブランチと違う | `branch_check` | `base-mismatch` | エージェントが `candidates` の値を `base` にして通し直す |
| 作業ディレクトリの git の remote が、Issue のリポジトリと異なる | `branch_check` | `repository-mismatch` | 利用者に示して止まる。Issue のリポの clone で作業する。セッションのディレクトリが別のリポなら、以降のツールすべてに、その clone を `directory` で渡す |
| Issue のリポジトリが、プロジェクトに登録されていない | `branch_check` | `not-in-project` | 設定ファイルに追加するかを利用者に聞き、答えを受けて追加する |
| Issue のリポジトリが、2 つ以上のプロジェクトに登録されている | `branch_check` | `not-in-project`（`message` に設定の名前の候補がある） | 使う設定を利用者に聞き、答えの名前を `project` に渡して通し直す |
| Issue が閉じている | `branch_check` | `issue-closed` | 利用者に示して止まる。開き直すかは利用者が決める |
| 前提が残っていて、スタックもできない | `branch_check` | `prerequisite-open` | 利用者に示して止まる。前提は残す。見直すかは利用者が決める |
| 判定に必要な読み取りが `reads` に無い | `branch_check` | `read-required` | 利用者に示して止まる。項目の `message` に、足りない公式の MCP の読み取りがある |
| ブランチ名の末尾が `/<Issue番号>` でない | `branch_check` | `branch-name` | 利用者に示して止まる |
| `branch_check` の後に、`base` のブランチが無くなった | github-ops の `link-branch` | 結果の JSON の `error.kind` が `github-not-found` | 利用者に示して止まる。`issue_read` から読み直し、`branch_check` からやり直す |

状況を着手前に把握したいときは、pecot-workflow の MCP ツール `session_show` を使う。作業中の Issue と、その OPEN/CLOSED が分かる。

未コミット差分はツールのガードの対象外で、AI と人間が `git status` で判断する。`git status` で前 Issue 由来の差分が残っていれば commit / stash / 破棄で clean にしてから着手する。

## 変更対象のリポジトリ限定（越境ガード）

計画・実装で変更するファイルは作業中の worktree の remote のリポ内に限定する。
着手前の条件が「着手してよい状態か」を扱うのに対し、本節は着手後に「どこまで触ってよいか」を扱う。

判定手段は次の 2 つ。

- git の remote（origin、無ければ最初）の owner/repo を取得する
- `session_show` を使って、作業中の Issue と状態を確認する

他リポの変更が必要になったときの手順は次のとおり。

1. 変更内容は当該リポの外で unified diff に書き起こし、`.pecot/work/<Issue番号>/<slug>.patch` に退避する。当該リポの作業ツリーは diff を作成する目的でも編集しない
2. 当該リポへの Issue 起票を提案する（起票するかはユーザーが判断する）

他リポの変更を持ち越す手段はパッチ退避だけにする。

ユーザーの明示指示があるときだけ、対象リポの WT へ移って作業する（編集は移った WT で行う）。

## フラグ一覧

pecot-workflow の MCP ツールと hooks は、セッションの作業対象やモードを `.pecot/state/` 配下のフラグファイルで共有する。
フラグはプロジェクトルート（worktree）ごとに独立する。

### プロジェクトルートの解決

MCP ツールは、入力 `directory` を渡せば、その git toplevel を基準にする。
`directory` を省くと、サーバの cwd の git toplevel（環境変数 `CLAUDE_PROJECT_DIR` があればそれ）を基準にする。
hooks は hook 入力の `cwd` の git toplevel を基準にする。
どちらもその直下の `.pecot/state/` を読み書きする。
ネストした clone 内で発火した hook はその clone を基準にする。

### MCP ツールと hooks が共有するフラグ

表の `session_start`・`pr_check` などは pecot-workflow の MCP ツールの名前を指す。

| フラグ | 内容 | 作成者 | 読み取り | 消し手 |
|--------|------|--------|--------|--------|
| `.pecot-session-title` | Claude Code のセッション名（`#<番号> <Issue タイトル>`。種別接頭辞なし・全体 40 文字） | `session_start` | `session-title.sh`（SessionStart / UserPromptSubmit。題名の番号がブランチ名の末尾の番号と一致するときだけ採用） | `session_finish`（終えた PR の Issue の記録のときだけ） |
| `.pecot-base` | 着手時に選んだ base（`<branch> <sha> [<owner/repo#N>]`。着手した Issue が別の Issue にスタックしたときだけ末尾にスタック先の Issue） | `session_start`・`pr_restack` | `session_show`・`pr_check`・`pr_restack` | `session_finish`（`.pecot-session-title` が終えた PR の Issue のときだけ） |

- `.pecot-base` が無い作業ディレクトリ（別の worktree や clone で checkout したブランチ）では、作業中の Issue の判定と git からスタック先を特定する。特定した結果はファイルに残さない
- 作業中の Issue は git の remote（origin、無ければ最初）とブランチ名の末尾の `/<番号>` から特定する。pecot-workflow の MCP ツール `session_show` で、Issue と OPEN/CLOSED を確認できる
- 後片付けの前に次の Issue に着手したときは、`.pecot-session-title` が次の Issue の番号になる。`session_finish` は、そのときの 2 つの記録を残す

### MCP ツール専用の状態ファイル

| ファイル | 内容 | 作成者 | 読み取り | 消し手 |
|----------|------|--------|--------|--------|
| `.pecot-restack` | 衝突で止まったスタックし直しの途中の記録 | `pr_restack` | `pr_restack`（`continue`・`abort`） | `pr_restack`（続行か取りやめ） |

### hooks 専用の状態ファイル

| ファイル | 作成者 | 読み取り | 消し手 |
|----------|--------|--------|--------|
| `session-title-sent` | `session-title.sh`（`<session_id>:<題名>`。`sessionTitle` を出力した直後） | `session-title.sh`（同じ題名を同じセッションに再送しない） | なし（次の題名で上書き） |
| `.plugin-sync-version` | `pecot-dir-init.sh`（`.pecot` の初期化の後） | `pecot-dir-init.sh`（`plugin.json` より新しければ初期化を省く） | なし |
