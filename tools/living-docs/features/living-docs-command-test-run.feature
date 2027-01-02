Feature: テストの実行（結果の記録と、名前の重複の検査）

  @LIVING_DOCS-COMMAND-TEST_RUN-001
  Rule: `allureReporter` は、nx の target として実行した vitest のテストの結果を、テストレポートの作成に使用する Allure の結果として記録する

    @component-integration @LIVING_DOCS-COMMAND-TEST_RUN-001-001
    Scenario: nx で target test-lib を実行すると、test-lib の結果として、テストの結果を記録する
      Given project のテストに、`allureReporter` が設定されている
      When 開発者が、nx で project sample の target test-lib を実行する
      Then 実行したテストの結果が、target test-lib の結果として記録される
      And テストを実行した環境として、OS の名前と Node.js のバージョンが記録される

    @component-integration @LIVING_DOCS-COMMAND-TEST_RUN-001-002
    Scenario: nx を使用せずにテストを実行すると、結果を記録しない
      Given project のテストに、`allureReporter` が設定されている
      When 開発者が、nx を使用せずにテストを実行する
      Then テストの結果が記録されない

  @LIVING_DOCS-COMMAND-TEST_RUN-002
  Rule: `allureReporter` は、テストレポートがテストを分類できるように、project・target・テストレベル・テストのファイルを、結果ごとに記録する

    @component-integration @LIVING_DOCS-COMMAND-TEST_RUN-002-001
    Scenario: project sample の target test-mcp を実行すると、結果に sample と test-mcp を記録する
      Given project のテストに、`allureReporter` が設定されている
      When 開発者が、nx で project sample の target test-mcp を実行する
      Then 結果の project が、sample になる
      And 結果の target が、test-mcp になる

    @component-integration @LIVING_DOCS-COMMAND-TEST_RUN-002-002
    Scenario: テストが振る舞いの項目の ID を指定しても、結果にテストのファイルを記録する
      Given project のテストに、`allureReporter` が設定されている
      And テストが、振る舞いの項目の ID を指定している
      When 開発者が、nx でテストを実行する
      Then 結果に、テストのファイルのパスが記録される
      And 結果に、項目の名前と ID が無い

    @component-integration @LIVING_DOCS-COMMAND-TEST_RUN-002-003
    Scenario: テストのファイルをコンポーネントテストに指定すると、結果のテストレベルにコンポーネントテストを記録する
      Given project のテストに、`allureReporter` が設定されている
      And project のテストレベルの設定で、テストのファイルがコンポーネントテストに指定されている
      When 開発者が、nx でテストを実行する
      Then 結果のテストレベルが、コンポーネントテストになる

  @LIVING_DOCS-COMMAND-TEST_RUN-003
  Rule: テストの記録のヘルパーは、テストの機能・ステップ・説明・添付を、テストレポートに記録する

    @component-integration @LIVING_DOCS-COMMAND-TEST_RUN-003-001
    Scenario: テストが説明・振る舞いの項目の ID・ステップ・添付を指定すると、ID を除く 3 つを結果に記録する
      Given テストが、説明「合計を確認する」を指定している
      And 同じテストが、振る舞いの項目の ID を指定している
      And 同じテストに、Given「条件」・When「操作」・Then「結果」のステップが、この順にある
      And 同じテストが、名前が「出力」で内容が「hello」の添付を指定している
      When 開発者が、nx でテストを実行する
      Then 結果の説明が、「合計を確認する」になる
      And 結果に、Given「条件」・When「操作」・Then「結果」のステップが、この順にある
      And 結果に、名前が「出力」で内容が「hello」の添付がある
      And 結果に、振る舞いの項目の ID が無い

    @component-integration @LIVING_DOCS-COMMAND-TEST_RUN-003-002
    Scenario: テストのファイルが機能 `LIVING_DOCS-COMMAND-LINT` を指定すると、ファイルのすべてのテストの結果に機能を記録する
      Given 2 件のテストのあるファイルが、機能 `LIVING_DOCS-COMMAND-LINT` を指定している
      When 開発者が、nx でテストを実行する
      Then 2 件の結果の機能が、どちらも `LIVING_DOCS-COMMAND-LINT` になる

  @LIVING_DOCS-COMMAND-TEST_RUN-004
  Rule: ステップの本体が失敗すると、ヘルパーは、そのステップを成功として記録せず、同じ例外をテストに伝える

    @component-integration @LIVING_DOCS-COMMAND-TEST_RUN-004-001
    Scenario: Then のステップで値の比較が失敗すると、テストが失敗し、Then のステップを失敗として記録する
      Given テストの Given と When のステップが、成功する内容になっている
      And 同じテストの Then のステップの値の比較が、失敗する内容になっている
      When 開発者が、nx でテストを実行する
      Then テストが失敗する
      And Then のステップが、失敗として記録される
      And Given と When のステップが、成功として記録される

  @LIVING_DOCS-COMMAND-TEST_RUN-005
  Rule: nx を使用せずに実行したテストでは、ヘルパーは、テストレポートの結果を記録せず、ステップの本体の結果をそのままテストに返す

    @component-integration @LIVING_DOCS-COMMAND-TEST_RUN-005-001
    Scenario: When のステップの返した値を確認するテストを、nx を使用せずに実行すると、テストが成功し、結果を記録しない
      Given テストが、説明・確認する項目の ID・ステップ・添付を指定している
      And 同じテストの Then のステップが、When のステップの返した値を確認している
      When 開発者が、nx を使用せずにテストを実行する
      Then テストの実行が成功する
      And 警告が表示されない
      And テストの結果が記録されない

  @LIVING_DOCS-COMMAND-TEST_RUN-006
  Rule: `unique-titles` は、1 つのテストのファイルの中で、`describe` から `it` までの題をつないだ名前が重複すると、重複した名前を表示してテストの実行を失敗にする

    @component-integration @LIVING_DOCS-COMMAND-TEST_RUN-006-001
    Scenario: 同じ `describe` の中に題が「a を読む」のテストが 2 つあると、重複した名前を表示して、テストの実行を失敗にする
      Given project のテストに、`unique-titles` が設定されている
      And `describe`「読む」の中に、題が「a を読む」のテストが 2 つある
      When 開発者が、テストを実行する
      Then 重複した名前として、「読む > a を読む」が表示される
      And テストの実行が失敗する

    @component-integration @LIVING_DOCS-COMMAND-TEST_RUN-006-002
    Scenario: 別の `describe` の中に題が「a を読む」のテストが 1 つずつあると、テストの実行を失敗にしない
      Given project のテストに、`unique-titles` が設定されている
      And `describe`「読む」と `describe`「書く」の中に、題が「a を読む」のテストが 1 つずつある
      When 開発者が、テストを実行する
      Then テストの実行が成功する
