Feature: check-pytest-scenarios

  @req-check-pytest-scenarios-001
  Rule: check-pytest-scenarios は、Given・When・Then の step を、この順に 1 つ以上ずつ記載していない pytest のテストを含む commit を中止する

    @system
    Scenario: When の step の無い pytest のテストを追加すると、commit を中止する
      Given 開発者が、Given と Then の step だけを記載したテストを `test_sample.py` に追加している
      When 開発者が `git commit` を実行する
        """
        .githooks/pre-commit/check-pytest-scenarios.py test_sample.py
        """
      Then commit が中止される
      And `test_sample.py` と、テストの関数の名前が表示される
