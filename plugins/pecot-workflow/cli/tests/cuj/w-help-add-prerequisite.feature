Feature: w-help

  Scenario: 前提を付けてから外すように頼むと、付けた前提を外し、Issue を Ready に戻す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot のボードの Ready の列に、前提の無い Issue が 2 件ある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-help #<前提を付ける Issue の番号> に #<前提にする Issue の番号> のマージ待ちの前提を付けて
      ---
      その前提を外して
      """
    Then 子のセッションが w-help スキルを呼び出す
    And スキルの観測で、1 つ目の依頼の間に、子のセッションが issue_dependency_write のツールを "add" を含む入力で呼び出す
    And スキルの観測で、2 つ目の依頼の間に、子のセッションが issue_dependency_write のツールを "remove" を含む入力で呼び出す
    And スキルの観測で、1 つ目の依頼の間に、子のセッションがボードのカードの "pecot-status" の欄に "Blocked" を書き込む
    And スキルの観測で、2 つ目の依頼の間に、子のセッションがボードのカードの "pecot-status" の欄に "Ready" を書き込む
