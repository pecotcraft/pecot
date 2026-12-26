Feature: check-direct-commit

  @req-check-direct-commit-001
  Rule: check-direct-commit は、main への変更を PR だけにするために、main のブランチでの commit を中止する。コミットメッセージが `chore(release)` で始まる、リリースのコミットは中止しない

    @system-integration
    Scenario: main のブランチでも、リリースのコミットは作成できる
      Given 開発者が、main のブランチにいる
      And コミットメッセージの 1 行目が、`chore(release): publish` になっている
      When 開発者が `git commit` を実行する
        """
        .githooks/commit-msg/check-direct-commit.sh .git/COMMIT_EDITMSG
        """
      Then commit が作成される
