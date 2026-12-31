Feature: allureReporter

  @req-allure-reporter-001
  Rule: `allureReporter` は、nx の target として実行した vitest のテストの結果を、テストレポートの作成に使用する Allure の結果として記録する

    @component-integration @scenario-allure-reporter-001
    Scenario: nx で target test-lib を実行すると、test-lib の結果として、テストの結果を記録する
      Given project のテストに、`allureReporter` が設定されている
      When 開発者が、nx で project sample の target test-lib を実行する
      Then 実行したテストの結果が、target test-lib の結果として記録される
      And テストを実行した環境として、OS の名前と Node.js のバージョンが記録される

    @component-integration @scenario-allure-reporter-002
    Scenario: nx を使用せずにテストを実行すると、結果を記録しない
      Given project のテストに、`allureReporter` が設定されている
      When 開発者が、nx を使用せずにテストを実行する
      Then テストの結果が記録されない

  @req-allure-reporter-002
  Rule: `allureReporter` は、テストレポートがテストを分類できるように、project・target・テストレベル・テストのファイルを、結果ごとに記録する

    @component-integration @scenario-allure-reporter-003
    Scenario: project sample の target test-mcp を実行すると、結果に sample と test-mcp を記録する
      Given project のテストに、`allureReporter` が設定されている
      When 開発者が、nx で project sample の target test-mcp を実行する
      Then 結果の project が、sample になる
      And 結果の target が、test-mcp になる

    @component-integration @scenario-allure-reporter-004
    Scenario: テストが振る舞いの項目の ID を指定しても、結果にテストのファイルを記録する
      Given project のテストに、`allureReporter` が設定されている
      And テストが、振る舞いの項目の ID を指定している
      When 開発者が、nx でテストを実行する
      Then 結果に、テストのファイルのパスが記録される
      And 結果に、項目の名前と ID が無い

    @component-integration @scenario-allure-reporter-005
    Scenario: テストのファイルをコンポーネントテストに指定すると、結果のテストレベルにコンポーネントテストを記録する
      Given project のテストに、`allureReporter` が設定されている
      And project のテストレベルの設定で、テストのファイルがコンポーネントテストに指定されている
      When 開発者が、nx でテストを実行する
      Then 結果のテストレベルが、コンポーネントテストになる
