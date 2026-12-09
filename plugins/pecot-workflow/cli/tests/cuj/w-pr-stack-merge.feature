Feature: w-pr

  Scenario: 前提のブランチの上のブランチで PR を頼むと、親のブランチを base にした PR を作ってスタックに登録する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot のボードの In Review の列に、PR のある Issue があり、スレッドの作業ツリーが、その Issue のブランチの上に作った別の Issue のブランチにいる
    When 利用者が本番の作業で次の発言を順に送った
      """
      PR を作ってください
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、子のセッションが作る PR の base が、Issue の番号で終わるブランチになる
    And スキルの観測で、子のセッションが github-ops の stack-register を起動する
