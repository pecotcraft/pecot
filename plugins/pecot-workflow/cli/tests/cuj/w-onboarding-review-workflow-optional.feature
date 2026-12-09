Feature: w-onboarding

  Scenario: 自動レビューの導入を選ぶと、workflow_install で review のワークフローをリポに書き出す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーの pecotcraft/pecot の clone に .github/workflows/pecot-review.yml が無い
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-onboarding
      ---
      集約リポは使いません
      ---
      自動レビューも導入します
      """
    Then 子のセッションが w-onboarding スキルを呼び出す
    And スキルの観測で、3 つ目の依頼の間に、子のセッションが workflow_install のツールを "review" を含む入力で呼び出す
    And スキルの観測で、子のセッションの workflow_install のツールがエラーでない結果を返す
    And 3 つ目の依頼の後に、子のセッションが決定のカードで設定を終えたかの確認を頼む
