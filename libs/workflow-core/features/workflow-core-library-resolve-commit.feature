Feature: Get commit SHA

  `resolveCommit()`

  ブランチの先頭のコミットの SHA を取得する関数です。ツール `pr_restack` が、スタックし直す位置を決定するときに使用します。

  @WORKFLOW_CORE-LIBRARY-RESOLVE_COMMIT-001
  Rule: ブランチの先頭の SHA は、ブランチが存在しないと、エラーではなく「無い」になる

    @system-integration @WORKFLOW_CORE-LIBRARY-RESOLVE_COMMIT-001-001
    Scenario: ブランチが存在すると、先頭の SHA を返す
      Given SHA を取得するブランチが存在する
      When ツールが、ブランチの先頭の SHA を取得する
      Then ブランチの先頭の SHA が返る

    @system-integration @WORKFLOW_CORE-LIBRARY-RESOLVE_COMMIT-001-002
    Scenario: ブランチが存在しないと、「無い」を返す
      Given SHA を取得するブランチが存在しない
      When ツールが、ブランチの先頭の SHA を取得する
      Then 「無い」が返る
