Feature: w-onboarding

  Scenario: 兄弟のリポに同じプロジェクトの設定があるまま導入を始めると、その設定を写して有効にする
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、兄弟のリポに検証用のボードの設定がある
    And スキルの前提として、子のセッションの clone から ".pecot/config" を消してある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-onboarding
      """
    Then 子のセッションが w-onboarding スキルを呼び出す
    And スキルの観測で、子のセッションが Bash のツールを "detect-sibling-config.cjs" を含む入力で呼び出す
    And スキルの観測で、子のセッションの作業ツリーに ".pecot/config/projects/github.com_pecotcraft_3.json" がある
    And スキルの観測で、子のセッションの project_activate のツールがエラーでない結果を返す
    And スキルの観測で、子のセッションの Bash のツールの結果に "MATCH:" が出る
