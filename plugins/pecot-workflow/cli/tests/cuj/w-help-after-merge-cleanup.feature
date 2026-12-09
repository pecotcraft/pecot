Feature: w-help

  Scenario: PR のマージの後に手元の片付けを頼むと、マージの後の手順を読んで Issue のブランチを片付ける
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Active" の列に Issue A がある
    And スキルの前提として、Issue A のブランチに "文書を足す" の commit を push してある
    And スキルの前提として、子のセッションの clone が Issue A のブランチにいる
    And スキルの前提として、Issue A のブランチに、題に接頭辞のある PR がある
    And スキルの前提として、Issue A の PR をテストがマージしてある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-help #{{pr:A}} がマージされたので、手元を片付けて
      """
    Then 子のセッションが w-help スキルを呼び出す
    And スキルの観測で、子のセッションが参照の "after-merge.md" を Read で読む
    And 子のセッションが session_finish のツールを呼び出す
    And スキルの観測で、子のセッションの作業ツリーに、前提の Issue A のブランチが無い
