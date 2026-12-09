Feature: w-onboarding

  Scenario: ボードの設定にリポが無いまま導入を始めると、今のリポを開発ブランチ付きで登録する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、子のセッションの clone の設定から、リポの登録を外してある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-onboarding
      ---
      集約リポは使いません
      ---
      開発ブランチは main にします
      """
    Then 子のセッションが w-onboarding スキルを呼び出す
    And スキルの観測で、子のセッションが project_link のツールを "pecotcraft/pecot-sandbox" を含む入力で呼び出す
    And スキルの観測で、子のセッションが project_link のツールを "develop_branch" を含む入力で呼び出す
    And スキルの観測で、子のセッションの project_link のツールがエラーでない結果を返す
