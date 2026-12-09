Feature: w-breakdown

  Scenario: 集約リポを設定したプロジェクトで Epic の分解を頼むと、設定のリポを成果物の作成先にする
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot のプロジェクトの設定に集約リポがあり、ボードの Backlog の列に Epic があり、リポに speckit がある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-breakdown #<Epic の番号>
      """
    Then 子のセッションが w-breakdown スキルを呼び出す
    And 子のセッションが project_get のツールを呼び出す
    And スキルの観測で、子のセッションの答えに "pecotcraft/pecot" が出る
    And スキルの観測で、子のセッションが作った Issue の題に "speckit で分解する:" が出る
