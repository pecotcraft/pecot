Feature: w-pr

  Scenario: 分解のタスクのブランチで PR を頼むと、本文で分解のタスクを閉じる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーが、pecotcraft/pecot の Epic の下の分解のタスクのブランチにいて、そのブランチに specify の成果物を push してある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-pr
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、子のセッションが作る PR の本文が、head のブランチの番号の Issue を Closes で閉じる
    And スキルの観測で、子のセッションが作る PR の本文に、番号の無い Closes の行が無い
