@component-integration
Feature: ISTQB のテストレベル

  Rule: .feature の Scenario は、テストレベルのタグに ISTQB の名前だけを使用する

    Scenario: タグ @system の Scenario は、check-features を通過する
      Given テストレベルのタグが @system の 1 つだけの Scenario を含む .feature がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs "$FIXTURE/sample.feature"
        """
      Then コマンドがエラーを表示せずに終了する

    Scenario: タグ @e2e の Scenario は、check-features で失敗する
      Given テストレベルのタグが @e2e だけの Scenario を含む .feature がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs "$FIXTURE/sample.feature"
        """
      Then コマンドが失敗し、次のメッセージを表示する
        """
        scenario needs exactly 1 test level tag of @component, @component-integration, @system; found none
        """

    Scenario: タグ @eval と @component の Scenario は、check-features で失敗する
      Given タグが @component と @eval の Scenario を含む .feature がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs "$FIXTURE/sample.feature"
        """
      Then コマンドが失敗し、次のメッセージを表示する
        """
        @eval is allowed only with @system
        """

  Rule: システムテストの Scenario は、システムテストのテストスイートだけで実行する

    Scenario: test-features-system は @system の Scenario だけを実行する
      Given タグ @system の Scenario と、失敗する @component-integration の Scenario が 1 つずつある
      When 開発者が次のコマンドを実行する
        """
        node libs/scenario-runs/bin/test-features.mjs --features "$FIXTURE"
        """
      Then 1 つの Scenario だけが実行され、パスする

    Scenario: test-features は @system の Scenario を実行しない
      Given タグ @component-integration の Scenario と、失敗する @system の Scenario が 1 つずつある
      When 開発者が次のコマンドを実行する
        """
        pnpm exec cucumber-js --config "$(realpath --relative-to=. "$FIXTURE/cucumber.mjs")" --tags 'not @system'
        """
      Then 1 つの Scenario だけが実行され、パスする

  Rule: テストレポートは、テストの結果を ISTQB のテストレベルで集計する

    Scenario: test-levels.txt でテストレベルが system のファイルの結果は、layer のラベルが system になる
      Given project の test-levels.txt に、テストのファイルのテストレベルを system とする行がある
      When 開発者が次のコマンドを実行する
        """
        source .githooks/scripts/test_report/allure-result.sh && allure_result_layer alpha/tests/a.bats "$FIXTURE"
        """
      Then layer のラベルの値として system を出力する

    Scenario: タグ @system の Scenario の結果は、layer のラベルが system になる
      Given タグ @system の Scenario があり、Allure の結果を書く設定がある
      When 開発者が次のコマンドを実行する
        """
        node libs/scenario-runs/bin/test-features.mjs --features "$FIXTURE"
        """
      Then Allure の結果の layer のラベルが system になる

    Scenario: test-levels.txt のテストレベルが e2e の行は、check-test-levels で失敗する
      Given project の test-levels.txt に、テストレベルが e2e の行がある
      When 開発者が次のコマンドを実行する
        """
        python3 .githooks/pre-commit/check-test-levels.py --root "$FIXTURE"
        """
      Then コマンドが失敗し、次のメッセージを表示する
        """
        error: alpha/test-levels.txt:1: test level 'e2e' is not one of component, component-integration, system
        """

    Scenario: テストレポートのテストピラミッドが、3 つのテストレベルで表示される
      Given 3 つのテストレベルのテストの結果がある
      When 開発者が次のコマンドを実行する
        """
        pnpm exec allure generate --config .githooks/scripts/test_report/allurerc.mjs --output "$REPORT" --clean "$RESULTS"
        """
      Then テストピラミッドのグラフのデータが、下から component・component-integration・system の 3 段になる
      And Allure の既定のほかのグラフも生成される
