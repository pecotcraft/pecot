Feature: w-onboarding

  Scenario: 自動レビューの導入を選ぶと、同梱の雛形と同じ版の review のワークフローをリポに書き出す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、子のセッションの clone から ".github/workflows/pecot-review.yml" を消してある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-onboarding
      ---
      集約リポは使いません
      ---
      自動レビューも導入します
      """
    Then 子のセッションが w-onboarding スキルを呼び出す
    And スキルの観測で、3 つ目の依頼の間に、子のセッションが workflow_install のツールを "review" を含む入力で呼び出す
    And スキルの観測で、子のセッションの作業ツリーの ".github/workflows/pecot-review.yml" が、同梱の雛形と同じ版になっている
    And 3 つ目の依頼の後に、子のセッションが決定のカードで設定を終えたかの確認を頼む
