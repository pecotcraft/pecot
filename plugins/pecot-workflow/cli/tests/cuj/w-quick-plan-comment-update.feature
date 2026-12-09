Feature: w-quick

  Scenario: 計画の手直しを頼むと、計画のコメントを増やさずに書き換える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot で、w-quick の計画の承認を待つ間に、計画の手直しを頼んだ
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-quick <小さな修正の内容>
      ---
      計画の Notes に確認の手順を足して
      """
    Then 子のセッションが w-quick スキルを呼び出す
    And スキルの観測で、2 つ目の依頼の間に、子のセッションが update_issue_comment のツールを呼び出す
    And スキルの観測で、2 つ目の依頼の間に、子のセッションが add_issue_comment のツールを呼び出さない
    And スキルの観測で、子のセッションが作った Issue に、計画のコメントを 1 回だけ投稿する
