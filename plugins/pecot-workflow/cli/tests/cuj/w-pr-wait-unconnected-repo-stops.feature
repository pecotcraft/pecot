Feature: w-pr

  Scenario: ボードにつないでいないリポの PR のマージを待とうとすると、待ち受けを続けられないことを伝えて止まる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And スキルの前提として、子のセッションの clone が、検証用のボードにつないでいない公開のリポの PR のブランチにいる
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-pr このブランチの PR は作成済みです。新しい PR は作らずに、CI とマージを待ってください
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、子のセッションの Bash のツールの結果に "ERROR: cannot keep waiting:" が出る
    And 子のセッションが create_pull_request のツールを呼び出さない
