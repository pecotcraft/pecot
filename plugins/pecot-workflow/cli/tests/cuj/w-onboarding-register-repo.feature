Feature: w-onboarding

  Scenario: ボードの設定にリポが無いまま導入を始めると、今のリポを開発ブランチ付きで登録する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーの pecotcraft/pecot の clone で、ボードの設定にリポの登録が無い
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-onboarding
      ---
      集約リポは使いません
      ---
      開発ブランチは main にします
      """
    Then 子のセッションが w-onboarding スキルを呼び出す
    And スキルの観測で、子のセッションが project_link のツールを "pecotcraft/pecot" を含む入力で呼び出す
    And スキルの観測で、子のセッションが project_link のツールを "develop_branch" を含む入力で呼び出す
    And スキルの観測で、子のセッションの project_link のツールがエラーでない結果を返す
