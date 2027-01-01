Feature: テストコードの検査（フック）

  @GITHOOKS-HOOK-TEST_CODE-001
  Rule: check-bats-explains は、テストレポートに説明を表示するために、本体の先頭で `explains` を呼び出していない bats のテストを含む commit を中止する

    @system @GITHOOKS-HOOK-TEST_CODE-001-001
    Scenario: `explains` の無い bats のテストを追加すると、commit を中止する
      Given 開発者が、`explains` を呼び出していない bats のテストを追加している
      When 開発者が commit する
      Then commit が中止される
      And 「bats の @test の本体の先頭で explains を呼んでください」が表示される

  @GITHOOKS-HOOK-TEST_CODE-002
  Rule: check-bats-scenarios は、Given・When・Then の step を、この順に 1 つ以上ずつ記載していない bats のテストを含む commit を中止する

    @system @GITHOOKS-HOOK-TEST_CODE-002-001
    Scenario: Then の step の無い bats のテストを追加すると、commit を中止する
      Given 開発者が、Given と When の step だけを記載した bats のテストを追加している
      When 開発者が commit する
      Then commit が中止される
      And 違反したテストのファイルと名前が表示される
      And Then の step の不足が表示される

  @GITHOOKS-HOOK-TEST_CODE-003
  Rule: check-pytest-scenarios は、Given・When・Then の step を、この順に 1 つ以上ずつ記載していない pytest のテストを含む commit を中止する

    @system @GITHOOKS-HOOK-TEST_CODE-003-001
    Scenario: When の step の無い pytest のテストを追加すると、commit を中止する
      Given 開発者が、Given と Then の step だけを記載した pytest のテストを追加している
      When 開発者が commit する
      Then commit が中止される
      And 違反したテストのファイルと名前が表示される
      And When の step の不足が表示される

  @GITHOOKS-HOOK-TEST_CODE-004
  Rule: check-pytest-titles は、`@allure.title` か、1 段落の docstring の無い pytest のテストを含む commit を中止する。テストレポートに、テストのタイトルと説明を表示するために確認する

    @system @GITHOOKS-HOOK-TEST_CODE-004-001
    Scenario: `@allure.title` の無い pytest のテストを追加すると、commit を中止する
      Given 開発者が、`@allure.title` の無い pytest のテストを追加している
      When 開発者が commit する
      Then commit が中止される
      And 違反したテストの名前が表示される
      And 「文字列を渡す @allure.title（題）が無い」が表示される

  @GITHOOKS-HOOK-TEST_CODE-005
  Rule: check-test-levels は、test-levels.txt のテストレベルが ISTQB の 4 つの名前でなければ失敗する

    @component-integration @GITHOOKS-HOOK-TEST_CODE-005-001
    Scenario: test-levels.txt に `e2e` のテストレベルを記載すると、commit を中止する
      Given project の test-levels.txt に、テストレベルが `e2e` の行がある
      When 開発者が、その test-levels.txt を commit する
      Then commit が中止される
      And 違反した行の位置が表示される
      And 使用できる 4 つのテストレベルが表示される
