Feature: check-test-levels

  @req-check-test-levels-001
  Rule: check-test-levels は、test-levels.txt のテストレベルが ISTQB の 4 つの名前でなければ失敗する

    @component-integration @scenario-check-test-levels-001
    Scenario: test-levels.txt に `e2e` のテストレベルを記載すると、commit を中止する
      Given project の test-levels.txt に、テストレベルが `e2e` の行がある
      When 開発者が、その test-levels.txt を commit する
      Then commit が中止される
      And 違反した行の位置が表示される
      And 使用できる 4 つのテストレベルが表示される
