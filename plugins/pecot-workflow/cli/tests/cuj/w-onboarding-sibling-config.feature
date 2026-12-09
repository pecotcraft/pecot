Feature: w-onboarding

  Scenario: 兄弟のリポに同じプロジェクトの設定があるまま導入を始めると、その設定を写して有効にする
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーの pecotcraft/pecot の clone に .pecot/config が無く、兄弟のリポにボードの 1 番の設定がある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-onboarding
      """
    Then 子のセッションが w-onboarding スキルを呼び出す
    And スキルの観測で、子のセッションが Bash のツールを "detect-sibling-config.cjs" を含む入力で呼び出す
    And スキルの観測で、子のセッションの Bash のツールの結果に "MATCH:" が出る
    And スキルの観測で、子のセッションの project_activate のツールの結果に "github.com_pecotcraft_1" が出る
    And スキルの観測で、子のセッションの project_activate のツールがエラーでない結果を返す
