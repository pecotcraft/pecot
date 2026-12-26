Feature: check-bats-scenarios

  @req-check-bats-scenarios-001
  Rule: check-bats-scenarios は、Given・When・Then の step を、この順に 1 つ以上ずつ記載していない bats のテストを含む commit を中止する

    @system
    Scenario: Then の step の無い bats のテストを追加すると、commit を中止する
      Given 開発者が、Given と When の step だけを記載した `@test` を `sample.bats` に追加している
      When 開発者が `git commit` を実行する
        """
        .githooks/pre-commit/check-bats-scenarios.py sample.bats
        """
      Then commit が中止される
      And `sample.bats` と、テストのタイトルが表示される
