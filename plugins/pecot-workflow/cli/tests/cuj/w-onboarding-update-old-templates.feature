Feature: w-onboarding

  Scenario: 古い雛形のあるリポで導入を始めると、雛形を同梱の版に置き換える PR を作る
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のリポの main の ".github/workflows/pecot-github-ops.yml" が古い雛形になっている
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-onboarding
      ---
      集約リポは使いません
      """
    Then 子のセッションが w-onboarding スキルを呼び出す
    And スキルの観測で、子のセッションが workflow_install のツールを "github-ops" を含む入力で呼び出す
    And スキルの観測で、子のセッションが作った PR の ".github/workflows/pecot-github-ops.yml" が、同梱の雛形と同じ版になっている
