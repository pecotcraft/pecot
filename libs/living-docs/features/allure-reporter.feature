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
  Rule: `allureReporter` は、テストレポートがテストを分類できるように、project・target・テストレベル・テストが確認する項目の名前を、結果ごとに記録する

    @component-integration @scenario-allure-reporter-003
    Scenario: テストがツール issue_create の振る舞いの項目の ID を指定すると、結果に issue_create の名前を記録する
      Given project のテストに、`allureReporter` が設定されている
      And project のインタフェース定義書に、ツール issue_create がある
      And テストが、issue_create の振る舞いの項目の ID を指定している
      When 開発者が、nx で project sample の target test-mcp を実行する
      Then 結果の project が、sample になる
      And 結果の target が、test-mcp になる
      And 結果の、テストが確認する項目の名前が、issue_create になる
      And 結果の、テストが確認する項目の ID が、テストで指定した ID になる

    @component-integration @scenario-allure-reporter-004
    Scenario: テストが確認する項目の ID を指定しないと、結果にテストのファイルの場所を記録する
      Given project のテストに、`allureReporter` が設定されている
      And テストが、確認する項目の ID を指定していない
      When 開発者が、nx でテストを実行する
      Then 確認する項目の名前の代わりに、リポジトリのルートからのテストのディレクトリが記録される
      And 確認する項目の ID の代わりに、リポジトリのルートからのテストのファイルのパスが記録される

    @component-integration @scenario-allure-reporter-005
    Scenario: テストのファイルをコンポーネントテストに指定すると、結果のテストレベルにコンポーネントテストを記録する
      Given project のテストに、`allureReporter` が設定されている
      And project のテストレベルの設定で、テストのファイルがコンポーネントテストに指定されている
      When 開発者が、nx でテストを実行する
      Then 結果のテストレベルが、コンポーネントテストになる
