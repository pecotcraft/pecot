Feature: Reset branch

  `resetHardTo()`

  手元のブランチを、指定したコミットに一致させる関数です。ツール `pr_restack` が、手元のブランチと remote のブランチの差を解消するときに使用します。

  @WORKFLOW_CORE-LIBRARY-RESET_HARD_TO-001
  Rule: 子ブランチを remote のブランチに一致させると、チェックアウトしているブランチを変更せずに、先頭が remote のブランチのコミットになる

    @system-integration @WORKFLOW_CORE-LIBRARY-RESET_HARD_TO-001-001
    Scenario: 先頭が異なる remote の子ブランチに一致させると、同じコミットになる
      Given 手元の子ブランチの先頭が、remote の子ブランチの先頭と異なる
      When ツールが、手元の子ブランチを remote の子ブランチに一致させる
      Then 手元の子ブランチの先頭が、remote の子ブランチと同じコミットになる
      And 作業ディレクトリのブランチが、子ブランチのままになる
