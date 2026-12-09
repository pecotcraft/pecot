Feature: w-backlog

  Scenario: Epic を頼むと、題が [Epic] の Issue を作り、ボードの Backlog の列に加える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot のプロジェクトの設定に、集約リポがある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-backlog <Epic の説明> の Epic を登録して
      """
    Then 子のセッションが w-backlog スキルを呼び出す
    And スキルの観測で、子のセッションが Issue を 1 件作る
    And スキルの観測で、子のセッションが作った Issue の題に "[Epic]" が出る
    And スキルの観測で、子のセッションがボードのカードの "pecot-status" の欄に "Backlog" を書き込む
