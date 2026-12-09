Feature: w-active

  Scenario: 前の PR の片付けが残ったまま次の Issue に着手すると、切り替えの前に手元を片付ける
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Active" の列に Issue A がある
    And スキルの前提として、Issue A のブランチに "文書を足す" の commit を push してある
    And スキルの前提として、子のセッションの clone が Issue A のブランチにいる
    And スキルの前提として、Issue A のブランチに、題に接頭辞のある PR がある
    And スキルの前提として、Issue A の PR をテストがマージしてある
    And スキルの前提として、検証用のボードの "Ready" の列に Issue B がある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-active #{{issue:B}}
      """
    Then 子のセッションが w-active スキルを呼び出す
    And スキルの観測で、子のセッションの session_start のツールの結果に "leftovers" が出る
    And 子のセッションが session_finish のツールを呼び出す
    And スキルの観測で、子のセッションの作業ツリーに、前提の Issue A のブランチが無い
