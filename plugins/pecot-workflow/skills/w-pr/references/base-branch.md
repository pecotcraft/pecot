# 比較するブランチの決定

Step 1 で、`session_show` の結果に `baseBranch` が無いときと、作業を開始したブランチを確認できない警告があるときに読む。

警告があるときは、[作業を開始したブランチの記録](#作業を開始したブランチの記録) の手順から始める。`baseBranch` が無いだけのときは、[案内された操作の実行](#案内された操作の実行) の手順から始める。

## 作業を開始したブランチの記録

前提の Issue の変更を PR に含めないよう、作業を開始したブランチを GitHub の PR と git の履歴から判定し、`session_start` で記録する。
`session_show` の結果に `activeIssue` が無いブランチでは、この手順を省き、結果の `baseBranch` を使用する。

1. 次の表の条件を上から順に確認し、最初に条件を満たした行の値を、`session_start` の入力にする。`<開発ブランチ>` は、`session_show` の `baseBranch` から remote の名前と `/` を除いたブランチを指す

   | 条件 | `base` | `sha` | `stacked_on` |
   |---|---|---|---|
   | ブランチの PR が開いている | PR の `base` のブランチ | `HEAD` と `origin/<base>` の merge-base | `base` が前提の Issue のブランチなら、その Issue |
   | 前提の Issue の PR のブランチから、作業を開始している（2 で判定する） | 前提の PR の head のブランチ | `HEAD` と前提の PR の head の merge-base | 前提の Issue |
   | どちらの条件も満たさない | `<開発ブランチ>` | `HEAD` と `origin/<開発ブランチ>` の merge-base | 省略する |

2. 前提の Issue の PR を、次の順に確認する
   1. `issue_dependency_read`（`get_blocked_by`）で、作業中の Issue の前提の Issue を読む。前提の Issue ごとに、`list_pull_requests`（`state: all`）から、head のブランチ名が `/<前提の Issue の番号>` で終わる PR を探す
   2. PR の head を `git fetch origin refs/pull/<PR の番号>/head` で取得し、`git merge-base HEAD FETCH_HEAD` を実行する。マージの後に head のブランチが削除されていても、この ref は残る
   3. `git merge-base --is-ancestor <merge-base> origin/<開発ブランチ>` の終了コードが 1 なら、その PR のブランチから作業を開始したと判定する。この条件を満たす PR が 2 件以上あれば、`git log --oneline <merge-base>..HEAD` の commit が最も少ない PR に決める
3. `issue_read`（`get`）で作業中の Issue の題を読み、`session_start` に `issue_ref`・`title` と、1 で決めた値を渡す
4. 前提の PR がマージ済みなら、[案内された操作の実行](#案内された操作の実行) の 1 と 2 のとおりに、変更をコミットしてから `pr_restack` でスタックし直す
5. `session_show` をもう一度呼び出し、`baseBranch` を読む。無ければ、[案内された操作の実行](#案内された操作の実行) に進む

## 案内された操作の実行

1. コミットしていない変更を、SKILL.md の Step 2 のとおりにコミットする。コミットしていない変更があると、`pr_restack` が失敗するため
2. `session_show` の `warnings` の案内に従う。`pr_restack` には、ツールの入力の説明にある `reads` を渡す。コンフリクトしたら、コンフリクトを解消し、`continue` を指定してもう一度呼び出す
3. `session_show` をもう一度呼び出し、結果を次の表の上から順に確認する。設定の問題の解決の後に、別の警告を初めて返すことがあるため

   | 結果 | 次の手順 |
   |---|---|
   | 作業を開始したブランチを確認できない警告がある | [作業を開始したブランチの記録](#作業を開始したブランチの記録) に進む |
   | `baseBranch` がある | SKILL.md の Step 1 の表に戻る |
   | `baseBranch` が無く、前の結果と異なる警告がある | 1 からやり直す |

次のときは、PR を作成せずに、比較するブランチを決定できない理由と `warnings` の文を利用者に伝えて止まる。

- 3 の結果に `baseBranch` が無く、前の結果と同じ警告がある
- 案内された操作が失敗した
- 使用するプロジェクトの設定のように、利用者の決定が必要になる。このときは候補の名前も伝える
