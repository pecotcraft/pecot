Feature: check-pytest-scenarios

  @req-check-pytest-scenarios-001
  Rule: check-pytest-scenarios は、Given・When・Then の step を、この順に 1 つ以上ずつ記載していない pytest のテストを含む commit を中止する

    @system @scenario-check-pytest-scenarios-001
    Scenario: When の step の無い pytest のテストを追加すると、commit を中止する
      Given 開発者が、Given と Then の step だけを記載した pytest のテストを追加している
      When 開発者が commit する
      Then commit が中止される
      And 違反したテストのファイルと名前が表示される
      And When の step の不足が表示される
