Feature: Get remote branch head

  `remoteBranchHead()`

  remote のブランチの先頭のコミットの SHA を取得する関数です。ツール `pr_restack` が、push の前に使用します。

  @WORKFLOW_CORE-LIBRARY-REMOTE_BRANCH_HEAD-001
  Rule: remote のブランチの確認は、手元のブランチと作業ディレクトリのファイルを変更しない

    @system-integration @WORKFLOW_CORE-LIBRARY-REMOTE_BRANCH_HEAD-001-001
    Scenario: remote の親ブランチの先頭を確認しても、手元の追跡ブランチは移動しない
      Given remote の親ブランチに、手元に無いコミットが 1 件追加されている
      When ツールが、remote のブランチの先頭を確認する
      Then 追加されたコミットの SHA が返る
      And 手元の追跡ブランチの指すコミットが、確認の前と一致する

  @WORKFLOW_CORE-LIBRARY-REMOTE_BRANCH_HEAD-002
  Rule: remote のブランチの確認は、ブランチが無い場合と、remote に接続できない場合を区別する

    @system-integration @WORKFLOW_CORE-LIBRARY-REMOTE_BRANCH_HEAD-002-001
    Scenario: remote にブランチがあると、先頭の SHA を返す
      Given 先頭を確認するブランチが、remote にある
      When ツールが、remote のブランチの先頭を確認する
      Then remote に接続できたことと、先頭の SHA が返る

    @system-integration @WORKFLOW_CORE-LIBRARY-REMOTE_BRANCH_HEAD-002-002
    Scenario: remote にブランチが無いと、接続できたことだけを返す
      Given 先頭を確認するブランチが、remote に無い
      When ツールが、remote のブランチの先頭を確認する
      Then remote に接続できたことだけが返る

    @system-integration @WORKFLOW_CORE-LIBRARY-REMOTE_BRANCH_HEAD-002-003
    Scenario: remote に接続できないと、接続できないことを返す
      Given ツールが、remote に接続できない
      When ツールが、remote のブランチの先頭を確認する
      Then remote に接続できないことが返る
