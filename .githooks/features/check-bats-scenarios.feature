Feature: check-bats-scenarios

  @req-check-bats-scenarios-001
  Rule: check-bats-scenarios は、Given・When・Then の step を、この順に 1 つ以上ずつ記載していない bats のテストを含む commit を中止する

    @system @scenario-check-bats-scenarios-001
    Scenario: Then の step の無い bats のテストを追加すると、commit を中止する
      Given 開発者が、Given と When の step だけを記載した bats のテストを追加している
      When 開発者が commit する
      Then commit が中止される
      And 違反したテストのファイルと名前が表示される
      And Then の step の不足が表示される
