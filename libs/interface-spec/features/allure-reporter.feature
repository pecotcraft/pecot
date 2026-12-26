Feature: allureReporter

  @req-allure-reporter-001
  Rule: `allureReporter` は、nx の target として実行した vitest のテストの結果を、テストレポートの作成に使用する Allure の結果として記録する

    @component-integration
    Scenario: nx の target として実行すると、project の `test-results/<target>/allure-results` に結果を記録する
      Given vitest の設定の `reporters` に、`allureReporter` を追加した project がある
      When 開発者が、nx で project `sample` の target `test-lib` を実行する
        """
        NX_TASK_TARGET_PROJECT=sample NX_TASK_TARGET_TARGET=test-lib node "$VITEST" run
        """
      Then project の `test-results/test-lib/allure-results` に、テストごとの結果のファイルがある
      And 同じディレクトリの `environment.properties` に、OS の名前と Node.js のバージョンがある

    @component-integration
    Scenario: nx を使用せずに vitest を実行すると、結果を記録しない
      Given vitest の設定の `reporters` に、`allureReporter` を追加した project がある
      When 開発者が、nx を使用せずに `vitest run` を実行する
        """
        node "$VITEST" run
        """
      Then project に `test-results` のディレクトリを作成しない

  @req-allure-reporter-002
  Rule: `allureReporter` は、テストレポートがテストを分類できるように、project・target・テストレベル・テストが確認する項目の名前を、結果ごとに記録する

    @component-integration
    Scenario: ID を記録したテストの結果に、その ID の項目のツールの名前を記録する
      Given project の `interface/generated.json` に、ID が `PW-ISSUE-CREATE` で名前が `issue_create` の項目がある
      And テストが、`verifies` で ID `PW-ISSUE-CREATE-01` を記録している
      When 開発者が、nx で project `sample` の target `test-mcp` を実行する
        """
        NX_TASK_TARGET_PROJECT=sample NX_TASK_TARGET_TARGET=test-mcp node "$VITEST" run
        """
      Then そのテストの結果のラベルの `project` が `sample`、`lane` が `test-mcp` になる
      And 同じ結果のラベルの `feature` が `issue_create`、`story` が `PW-ISSUE-CREATE-01` になる

    @component-integration
    Scenario: ID を記録しないテストの結果に、テストのファイルのディレクトリとパスを記録する
      Given テスト `tests/sample.test.ts` が、`verifies` を呼び出していない
      When 開発者が、nx で project `sample` の target `test-lib` を実行する
        """
        NX_TASK_TARGET_PROJECT=sample NX_TASK_TARGET_TARGET=test-lib node "$VITEST" run
        """
      Then そのテストの結果のラベルの `feature` が、リポジトリのルートからのテストのディレクトリになる
      And `story` が、リポジトリのルートからのテストのファイルのパスになる

    @component-integration
    Scenario: project の `test-levels.txt` の指定のとおりに、テストレベルを記録する
      Given project の `test-levels.txt` に、`component tests/sample.test.ts` の行がある
      When 開発者が、nx で project `sample` の target `test-lib` を実行する
        """
        NX_TASK_TARGET_PROJECT=sample NX_TASK_TARGET_TARGET=test-lib node "$VITEST" run
        """
      Then `tests/sample.test.ts` のテストの結果のラベルの `layer` が、`component` になる
