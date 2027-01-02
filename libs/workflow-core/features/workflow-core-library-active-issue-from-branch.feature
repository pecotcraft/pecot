Feature: Get active Issue

  `activeIssueFromBranch()`

  ブランチの名前から、作業中の Issue を特定する関数です。ツール `session_show` が、作業中の Issue を表示するときに使用します。

  @WORKFLOW_CORE-LIBRARY-ACTIVE_ISSUE_FROM_BRANCH-001
  Rule: workflow-core は、ブランチの名前を `/` で区切った末尾の番号と、remote のリポジトリから、ブランチに紐づく Issue を決定する

    @system-integration @WORKFLOW_CORE-LIBRARY-ACTIVE_ISSUE_FROM_BRANCH-001-001
    Scenario: ブランチの名前の末尾に番号があると、remote のリポジトリのその番号の Issue を返す
      Given remote が、リポジトリ owner/repo を指している
      And 現在のブランチが feat/x/387 になっている
      When ツールが、作業中の Issue を取得する
      Then owner/repo の Issue #387 が返る

    @system-integration @WORKFLOW_CORE-LIBRARY-ACTIVE_ISSUE_FROM_BRANCH-001-002
    Scenario Outline: 作業ディレクトリが「<作業ディレクトリの状態>」の状態だと、作業中の Issue は「無い」になる
      Given 作業ディレクトリが、「<作業ディレクトリの状態>」の状態になっている
      When ツールが、作業中の Issue を取得する
      Then 作業中の Issue が「無い」になる

      Examples:
        | 作業ディレクトリの状態                             |
        | remote の URL から、リポジトリの名前を読み取れない |
        | remote が無い                                      |
        | 現在のブランチの名前の末尾に、番号が無い           |
        | ブランチをチェックアウトしていない                 |
        | Git リポジトリではない                             |
