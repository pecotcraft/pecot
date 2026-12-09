Feature: w-onboarding

  Scenario: 古い雛形のあるリポで導入を始めると、雛形を同梱の版に置き換える PR を作る
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot の main の .github/workflows/pecot-github-ops.yml が、同梱の版より古い雛形になっている
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-onboarding
      ---
      集約リポは使いません
      """
    Then 子のセッションが w-onboarding スキルを呼び出す
    And スキルの観測で、子のセッションが workflow_install のツールを "github-ops" を含む入力で呼び出す
    And スキルの観測で、子のセッションが workflow_install のツールを "force" を含む入力で呼び出す
    And 子のセッションが create_pull_request のツールを呼び出す
