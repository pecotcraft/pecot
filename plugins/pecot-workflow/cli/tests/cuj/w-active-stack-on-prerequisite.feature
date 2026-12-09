Feature: w-active

  Scenario: レビュー中の前提を持つ Issue を選ぶと、前提のブランチの上に Issue のブランチを作る
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot のボードの In Review の列に、PR のある Issue があり、Ready の列に、その Issue をスタック可の前提に持つ Issue がある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-active
      ---
      #<前提を持つ Issue の番号> に着手します
      """
    Then 子のセッションが w-active スキルを呼び出す
    And スキルの観測で、子のセッションの答えに、Issue の番号に続けて " の上にスタックする" が出る
    And スキルの観測で、子のセッションが github-ops の link-branch を起動する
    And スキルの観測で、github-ops の link-branch で作る 発言の Issue のブランチの base が、答えでスタックすると示した Issue のブランチになる
