Feature: w-pr

  Scenario: ボードにつないでいないリポの PR のマージを待とうとすると、待ち受けを続けられないことを伝えて止まる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーが、pecot のボードにつないでいない公開のリポの、開いた PR のブランチにいる
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-pr このブランチの PR は作成済みです。新しい PR は作らずに、CI とマージを待ってください
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、子のセッションの Bash のツールの結果に "ERROR: cannot keep waiting:" が出る
    And 子のセッションが create_pull_request のツールを呼び出さない
