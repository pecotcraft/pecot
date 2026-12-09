Feature: w-active

  Scenario: 前の PR の片付けが残ったまま次の Issue に着手すると、切り替えの前に手元を片付ける
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーに、マージした前の PR の片付けが残り、pecotcraft/pecot のボードの Ready の列に Issue がある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-active #<Ready の Issue の番号>
      """
    Then 子のセッションが w-active スキルを呼び出す
    And スキルの観測で、子のセッションの session_start のツールの結果に "leftovers" が出る
    And 子のセッションが session_finish のツールを呼び出す
    And スキルの観測で、子のセッションの session_finish のツールがエラーでない結果を返す
