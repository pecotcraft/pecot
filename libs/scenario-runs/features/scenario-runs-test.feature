Feature: テスト

  @req-scenario-runs-test-001
  Rule: シナリオの結果に、シナリオのテストレベルのタグを記載する。テストレポートが、結果をテストレベルで分けて集計できるようにするため

    @component-integration
    Scenario: タグ @system の Scenario の結果は、layer のラベルが system になる
      Given タグ @system の Scenario があり、Allure の結果を書く設定がある
      When 開発者が次のコマンドを実行する
        """
        node libs/scenario-runs/bin/test-features.mjs --features "$FIXTURE"
        """
      Then Allure の結果の layer のラベルが system になる
