Feature: テスト

  @req-scenario-runs-test-001
  Rule: シナリオの結果に、シナリオのテストレベルのタグを記載する。テストレポートが、結果をテストレベルで分けて集計できるようにするため

    @component-integration @scenario-scenario-runs-test-001
    Scenario: システムテストのシナリオを実行すると、結果のテストレベルにシステムテストを記載する
      Given システムテストのシナリオが 1 つある
      When 開発者が、シナリオを実行する
      Then シナリオの結果のテストレベルに、システムテストが記載される
