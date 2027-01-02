Feature: Get common ancestor

  `mergeBase()`

  2 つのブランチの共通の祖先のコミットを取得する関数です。ツール `pr_restack` が、スタックし直した結果を確認するときに使用します。

  @WORKFLOW_CORE-LIBRARY-MERGE_BASE-001
  Rule: 2 つのブランチの共通の祖先は、共通のコミットが存在しないと、エラーではなく「無い」になる

    @system-integration @WORKFLOW_CORE-LIBRARY-MERGE_BASE-001-001
    Scenario: 共通のコミットがあると、共通の祖先を返す
      Given 子ブランチが、main の先頭のコミットを含む
      When ツールが、子ブランチと main の共通の祖先を取得する
      Then main の先頭の SHA が返る

    @system-integration @WORKFLOW_CORE-LIBRARY-MERGE_BASE-001-002
    Scenario: 共通のコミットが無いと、「無い」を返す
      Given 子ブランチと main に、共通のコミットが無い
      When ツールが、子ブランチと main の共通の祖先を取得する
      Then 「無い」が返る
