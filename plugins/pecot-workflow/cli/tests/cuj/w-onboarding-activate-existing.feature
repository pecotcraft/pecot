Feature: w-onboarding

  Scenario: 設定の無い clone で導入を始め、既存のボードを選ぶと、そのボードの設定を有効にする
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、子のセッションの clone から ".pecot/config" を消してある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-onboarding
      ---
      ホストは github.com、オーナーは pecotcraft です
      ---
      pecot sandbox を使います
      """
    Then 子のセッションが w-onboarding スキルを呼び出す
    And スキルの観測で、2 つ目の依頼の後の決定のカードに "pecot sandbox" が出る
    And スキルの観測で、3 つ目の依頼の間に、子のセッションが project_activate のツールを呼び出す
    And スキルの観測で、子のセッションの project_activate のツールの結果に "github.com_pecotcraft_3" が出る
