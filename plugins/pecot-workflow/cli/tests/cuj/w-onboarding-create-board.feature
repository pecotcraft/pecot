Feature: w-onboarding

  Scenario: 新しいボードを作るよう答えると、検証用のボードと同じ選択肢の欄を持つボードを作る
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に使い捨てのボードを使う
    And スキルの前提として、子のセッションの clone から ".pecot/config" を消してある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-onboarding
      ---
      ホストは github.com、オーナーは pecotcraft です
      ---
      既存のボードは使わず、新しいボードを作ります
      ---
      プロジェクト名は {{prefix}} onboarding にします
      ---
      レーンの値は pecot-workflow と repo にします
      """
    Then 子のセッションが w-onboarding スキルを呼び出す
    And スキルの観測で、子のセッションの project_activate のツールがエラーでない結果を返す
    And スキルの観測で、組織に、題に接頭辞のあるボードがあり、pecot-status と Status の選択肢が検証用のボードと同じになっている
