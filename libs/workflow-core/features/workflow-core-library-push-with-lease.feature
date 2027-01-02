Feature: Replace remote branch

  `pushWithLease()`

  remote のブランチを、手元のブランチで置き換える関数です。ツール `pr_restack` が、スタックし直した後に使用します。

  @WORKFLOW_CORE-LIBRARY-PUSH_WITH_LEASE-001
  Rule: remote のブランチを置き換える push は、remote のブランチの先頭が、ツールが確認した commit のときだけ実行する。先頭が異なると、remote を変更せずに拒否を返す

    @system-integration @WORKFLOW_CORE-LIBRARY-PUSH_WITH_LEASE-001-001
    Scenario: remote の子ブランチの先頭が、ツールが確認したコミットと一致すると、remote の子ブランチを置き換える
      Given 子ブランチをスタックし直している
      And remote の子ブランチの先頭が、ツールが確認したコミットと一致する
      When ツールが、子ブランチを push する
      Then push が成功する
      And remote の子ブランチの先頭が、手元の子ブランチと同じコミットになる

    @system-integration @WORKFLOW_CORE-LIBRARY-PUSH_WITH_LEASE-001-002
    Scenario: remote の子ブランチの先頭が、ツールが確認したコミットと異なると、push を拒否する
      Given 子ブランチに、push していないコミットがある
      And remote の子ブランチの先頭が、ツールが確認したコミットと異なる
      When ツールが、子ブランチを push する
      Then push が拒否される
      And remote の子ブランチの先頭が、push の前と一致する
