Feature: w-pr

  Scenario: Issue のブランチで PR を頼むと、開発ブランチへの PR を作り、本文で Issue を閉じる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーが、pecotcraft/pecot のボードの Active の列の Issue のブランチにいて、そのブランチに文書を足す commit を push してある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-pr
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、子のセッションが作る PR の base が "main" になる
    And スキルの観測で、子のセッションが作る PR の本文が、head のブランチの番号の Issue を Closes で閉じる
    And スキルの観測で、子のセッションが作る PR の本文に、番号の無い Closes の行が無い
