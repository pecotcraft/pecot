Feature: Compare branch files

  `hasSameTree()`

  2 つのブランチのファイルの内容が同じかを比較する関数です。ツール `pr_restack` が、スタックし直した結果が remote にあるかを確認するときに使用します。

  @WORKFLOW_CORE-LIBRARY-HAS_SAME_TREE-001
  Rule: remote のブランチとの比較は、もし git が内容の差のほかの理由で失敗したなら、「異なる」の結果を返さずに、エラーになる

    @system-integration @WORKFLOW_CORE-LIBRARY-HAS_SAME_TREE-001-001
    Scenario: 比較する remote のブランチが存在しないと、異なると判定せず、エラーになる
      Given 比較する remote のブランチが存在しない
      When ツールが、子ブランチを、存在しない remote のブランチと比較する
      Then git の失敗を示すエラーになる
