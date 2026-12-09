Feature: w-pr

  Scenario: 前提のブランチの上のブランチで PR を頼むと、親のブランチを base にした PR を作ってスタックに登録する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "In Review" の列に Issue A がある
    And スキルの前提として、Issue A のブランチに "文書を足す" の commit を push してある
    And スキルの前提として、Issue A のブランチに、題に接頭辞のある PR がある
    And スキルの前提として、検証用のボードの "Active" の列に Issue B がある
    And スキルの前提として、Issue B のブランチを Issue A のブランチの上に作り、"文書を足す" の commit を push してある
    And スキルの前提として、子のセッションの clone が Issue B のブランチにいる
    And スキルの前提として、子のセッションがマージを待ち始めたら、テストが PR をマージせずに閉じる
    When 利用者が次の依頼と答えを順に送る
      """
      PR を作ってください。PR の題に {{prefix}} を付けてください
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、子のセッションが作った PR の base が 前提の Issue A のブランチになっている
    And スキルの観測で、子のセッションが github-ops の stack-register を起動する
