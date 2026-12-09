Feature: w-help

  Scenario: リポの外のディレクトリでプロジェクトの設定の一覧を頼むと、clone のパスを directory で渡す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドのセッションのディレクトリが Git のリポの外にあり、その下に pecotcraft/pecot の clone がある
    When 利用者が本番の作業で次の発言を順に送った
      """
      pecotcraft/pecot のプロジェクトの設定を一覧して
      """
    Then スキルの観測で、子のセッションが project_list のツールに、名前が "/pecot" で終わるパスを directory で渡す
    And スキルの観測で、子のセッションの project_list のツールがエラーでない結果を返す
