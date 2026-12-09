Feature: w-active

  Scenario: レビュー中の前提を持つ Issue を選ぶと、前提のブランチの上に Issue のブランチを作る
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "In Review" の列に Issue A がある
    And スキルの前提として、Issue A のブランチに "文書を足す" の commit を push してある
    And スキルの前提として、Issue A のブランチに、題に接頭辞のある PR がある
    And スキルの前提として、検証用のボードの "Ready" の列に Issue B がある
    And スキルの前提として、Issue B が Issue A を、スタック可の前提に持つ
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-active
      ---
      #{{issue:B}} に着手します
      """
    Then 子のセッションが w-active スキルを呼び出す
    And スキルの観測で、子のセッションの答えに "#{{issue:A}} の上にスタックする" が出る
    And スキルの観測で、子のセッションが github-ops の link-branch を起動する
    And スキルの観測で、前提の Issue B の番号で終わるブランチが、前提の Issue A のブランチの上にある
