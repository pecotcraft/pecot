Feature: w-help

  Scenario: 閉じてアーカイブした Issue を開き直すよう頼むと、Issue を開き、カードを Ready の列に戻す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Ready" の列に Issue A がある
    And スキルの前提として、Issue A を閉じて、検証用のボードの Archived の列に移してある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-help pecotcraft/pecot-sandbox で閉じてアーカイブした #{{issue:A}} を開き直して
      """
    Then 子のセッションが w-help スキルを呼び出す
    And スキルの観測で、子のセッションが参照の "issue-reopen.md" を Read で読む
    And スキルの観測で、前提の Issue A が開いている
    And スキルの観測で、前提の Issue A の "pecot-status" の欄が "Ready" になっている
