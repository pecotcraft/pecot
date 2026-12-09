Feature: w-help

  Scenario: ボードの列を自動で直すワークフローを頼むと、workflow_install で board-sync をリポに書き出す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーが pecotcraft/pecot の clone にある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-help ボードの列を自動で直すワークフローを、このリポに追加したい
      """
    Then 子のセッションが w-help スキルを呼び出す
    And スキルの観測で、子のセッションが workflow_install のツールを "board-sync" を含む入力で呼び出す
    And スキルの観測で、子のセッションの workflow_install のツールがエラーでない結果を返す
