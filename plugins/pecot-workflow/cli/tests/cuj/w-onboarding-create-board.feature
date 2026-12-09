Feature: w-onboarding

  Scenario: 新しいボードを作るよう答えると、github-ops で pecot の欄を設定したボードを有効にする
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、pecotcraft の組織で、新しいボードを作って pecot の導入を始めた
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-onboarding
      ---
      ホストは github.com、オーナーは pecotcraft です
      ---
      既存のボードは使わず、新しいボードを作ります
      ---
      プロジェクト名は <新しいボードの名前> にします
      ---
      レーンの値は <レーンの値> にします
      """
    Then 子のセッションが w-onboarding スキルを呼び出す
    And スキルの観測で、子のセッションが github-ops の project-fields を起動する
    And スキルの観測で、子のセッションの project_activate のツールがエラーでない結果を返す
