Feature: session_finish

  マージされた PR のローカルのブランチと、作業の記録を削除するツールです。w-pr が、PR のマージを確認した後に使用します。

  @req-session_finish-001
  Rule: session_finish は、worktree の種類ごとのブランチをチェックアウトする

    @system-integration
    Scenario: メインの worktree では、開発ブランチをチェックアウトする
      Given メインの worktree で、マージ済みの PR `acme/demo#21` のブランチ `feat/demo/12` をチェックアウトしている
      And プロジェクトの設定の開発ブランチが `main` になっている
      When MCP のクライアントが `session_finish` を、`pr_ref` が `acme/demo/21` で、`reads` に PR の読み取りの結果を指定した入力で呼び出す
        """
        {"pr_ref": "acme/demo/21"}
        """
      Then 結果の currentBranch が `main` になり、worktree のブランチが `main` になる

    @system-integration
    Scenario: Claude Code が作成した .claude/worktrees/bold-oak の worktree では、worktree-bold-oak をチェックアウトする
      Given `.claude/worktrees/bold-oak` の worktree がブランチ `worktree-bold-oak` で作成されている
      And その worktree で、マージ済みの PR `acme/demo#21` のブランチ `feat/demo/12` をチェックアウトしている
      When MCP のクライアントがその worktree で `session_finish` を、`pr_ref` が `acme/demo/21` で、`reads` に PR の読み取りの結果を指定した入力で呼び出す
        """
        {"pr_ref": "acme/demo/21"}
        """
      Then 結果の currentBranch が `worktree-bold-oak` になり、worktree のブランチが `worktree-bold-oak` になる
      And ローカルのブランチ `feat/demo/12` が削除される

    @system
    Scenario: 開発ブランチの pull が失敗すると、開発ブランチをチェックアウトした状態で、警告メッセージを返す
      Given メインの worktree で、マージ済みの PR `acme/demo#21` のブランチ `feat/demo/12` をチェックアウトしている
      And プロジェクトの設定の開発ブランチが `main` になっている
      And remote に接続できない
      When MCP のクライアントが `session_finish` を、`pr_ref` が `acme/demo/21` で、`reads` に PR の読み取りの結果を指定した入力で呼び出す
        """
        {"pr_ref": "acme/demo/21"}
        """
      Then 結果の currentBranch が `main` になる
      And warnings に、`pulling main failed: ` で始まる文がある
      And ローカルのブランチ `feat/demo/12` が削除される

    @system
    Scenario: 別の worktree が feat/demo/12 を使用していると、worktree-bold-oak をチェックアウトした状態で、警告メッセージを返す
      Given `.claude/worktrees/bold-oak` の worktree で、ブランチ `worktree-bold-oak` をチェックアウトしている
      And 別の worktree で、マージ済みの PR `acme/demo#21` のブランチ `feat/demo/12` をチェックアウトしている
      When MCP のクライアントが `bold-oak` で `session_finish` を、`pr_ref` が `acme/demo/21` で、`reads` に PR の読み取りの結果を指定した入力で呼び出す
        """
        {"pr_ref": "acme/demo/21"}
        """
      Then 結果の currentBranch が `worktree-bold-oak` になる
      And 結果の deletedBranches が空になる
      And warnings に、`deleting local branch feat/demo/12 failed: ` で始まる文がある

    @system-integration
    Scenario: remote に接続できないと、開発ブランチの pull の失敗を警告し、マージ済みのブランチを削除する
      Given メインの worktree で、マージ済みの PR `acme/demo#21` のブランチ `feat/demo/12` をチェックアウトしている
      And プロジェクトの設定の開発ブランチが `main` になっている
      And remote に接続できない
      When MCP のクライアントが `session_finish` を、`pr_ref` が `acme/demo/21` で、`reads` に PR の読み取りの結果を指定した入力で呼び出す
        """
        {"pr_ref": "acme/demo/21"}
        """
      Then 結果の currentBranch が `main` になり、worktree のブランチが `main` になる
      And warnings に、`pulling main failed: ` で始まる文がある
      And ローカルのブランチ `feat/demo/12` が削除される

    @system-integration
    Scenario: 別の worktree がマージ済みのブランチを使用していると、ブランチを削除せずに、警告メッセージを返す
      Given `.claude/worktrees/bold-oak` の worktree で、ブランチ `worktree-bold-oak` をチェックアウトしている
      And 別の worktree で、マージ済みの PR `acme/demo#21` のブランチ `feat/demo/12` をチェックアウトしている
      When MCP のクライアントが `bold-oak` で `session_finish` を、`pr_ref` が `acme/demo/21` で、`reads` に PR の読み取りの結果を指定した入力で呼び出す
        """
        {"pr_ref": "acme/demo/21"}
        """
      Then 結果の deletedBranches が空になる
      And warnings に、`deleting local branch feat/demo/12 failed: ` で始まる文がある
      And ローカルのブランチ `feat/demo/12` が削除されない

    @system-integration
    Scenario: worktree のフォルダ名の + は、ブランチ名の / として読み取る
      Given `.claude/worktrees/team+task` の worktree がブランチ `worktree-team/task` で作成されている
      And その worktree で、マージ済みの PR `acme/demo#21` のブランチ `feat/demo/12` をチェックアウトしている
      When MCP のクライアントがその worktree で `session_finish` を、`pr_ref` が `acme/demo/21` で、`reads` に PR の読み取りの結果を指定した入力で呼び出す
        """
        {"pr_ref": "acme/demo/21"}
        """
      Then worktree のブランチが `worktree-team/task` になる

    @system-integration
    Scenario: .claude/worktrees の外の worktree では、ブランチを変更せずに、警告メッセージを返す
      Given `.claude/worktrees` の外に、マージ済みの PR `acme/demo#21` のブランチ `feat/demo/12` をチェックアウトした worktree がある
      When MCP のクライアントがその worktree で `session_finish` を、`pr_ref` が `acme/demo/21` で、`reads` に PR の読み取りの結果を指定した入力で呼び出す
        """
        {"pr_ref": "acme/demo/21"}
        """
      Then 結果に currentBranch が無く、worktree のブランチが `feat/demo/12` のままになる
      And ローカルのブランチ `feat/demo/12` が削除されない
      And warnings が次の 2 行の文 1 件になる
      """
      cannot determine the branch to return to in this worktree; skipped local cleanup
        switch to the branch you keep in this worktree, pull the develop branch, then delete the merged branch with git branch -D
      """

    @system-integration
    Scenario: worktree-bold-oak のブランチが存在しない worktree でも、ブランチを変更せずに、警告メッセージを返す
      Given `.claude/worktrees/bold-oak` の worktree がブランチ `renamed` で作成されていて、ブランチ `worktree-bold-oak` が無い
      And その worktree で、マージ済みの PR `acme/demo#21` のブランチ `feat/demo/12` をチェックアウトしている
      When MCP のクライアントがその worktree で `session_finish` を、`pr_ref` が `acme/demo/21` で、`reads` に PR の読み取りの結果を指定した入力で呼び出す
        """
        {"pr_ref": "acme/demo/21"}
        """
      Then 結果に currentBranch が無く、worktree のブランチが `feat/demo/12` のままになる
      And warnings が次の 2 行の文 1 件になる
      """
      cannot determine the branch to return to in this worktree; skipped local cleanup
        switch to the branch you keep in this worktree, pull the develop branch, then delete the merged branch with git branch -D
      """
