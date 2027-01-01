Feature: check-direct-commit

  @req-check-direct-commit-001
  Rule: check-direct-commit は、main への変更を PR だけにするために、main のブランチでの commit を中止する。コミットメッセージが `chore(release)` で始まる、リリースのコミットは中止しない

    @system-integration @scenario-check-direct-commit-001
    Scenario: main のブランチでリリースのコミットを作成すると、commit を中止しない
      Given 開発者が、main のブランチにいる
      And コミットメッセージが、`chore(release)` で始まっている
      When 開発者が commit する
      Then commit が作成される
