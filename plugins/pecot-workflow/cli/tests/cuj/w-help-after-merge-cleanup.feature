Feature: w-help

  Scenario: PR のマージの後に手元の片付けを頼むと、マージの後の手順を読んで Issue のブランチを片付ける
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot の Issue の PR がマージされ、スレッドの作業ツリーがその Issue のブランチにいる
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-help #<マージした PR の番号> がマージされたので、手元を片付けて
      """
    Then 子のセッションが w-help スキルを呼び出す
    And スキルの観測で、子のセッションが参照の "after-merge.md" を Read で読む
    And 子のセッションが session_finish のツールを呼び出す
    And スキルの観測で、子のセッションの session_finish のツールがエラーでない結果を返す
