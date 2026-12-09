Feature: w-onboarding

  Scenario: 設定の無い clone で導入を始め、既存のボードを選ぶと、そのボードの設定を有効にする
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーの pecotcraft/pecot の clone に .pecot/config が無く、pecotcraft の組織にボードの 1 番がある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-onboarding
      ---
      ホストは github.com、オーナーは pecotcraft です
      ---
      <既存のボードの名前> を使います
      """
    Then 子のセッションが w-onboarding スキルを呼び出す
    And 2 つ目の依頼の後に、子のセッションが決定のカードで使うボードの選択を頼む
    And スキルの観測で、3 つ目の依頼の間に、子のセッションが project_activate のツールを呼び出す
    And スキルの観測で、子のセッションの project_activate のツールの結果に "github.com_pecotcraft_1" が出る
