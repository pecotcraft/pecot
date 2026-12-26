Feature: check-bats-explains

  @req-check-bats-explains-001
  Rule: check-bats-explains は、テストレポートに説明を表示するために、本体の先頭で `explains` を呼び出していない bats のテストを含む commit を中止する

    @system
    Scenario: `explains` の無い bats のテストを追加すると、commit を中止する
      Given 開発者が、`explains` を呼び出していない `@test` を `sample.bats` に追加している
      When 開発者が `git commit` を実行する
        """
        .githooks/pre-commit/check-bats-explains.py sample.bats
        """
      Then commit が中止される
      And 「bats の @test の本体の先頭で explains を呼んでください」と表示される
