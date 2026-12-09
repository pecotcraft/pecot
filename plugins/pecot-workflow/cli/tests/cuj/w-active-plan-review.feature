Feature: w-active

  Scenario: Ready の Issue に着手すると、計画を投稿する前に w-plan-reviewer に計画を確かめさせる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Ready" の列に Issue A がある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-active pecotcraft/pecot-sandbox の #{{issue:A}}
      """
    Then 子のセッションが w-active スキルを呼び出す
    And スキルの観測で、子のセッションが w-plan-reviewer のエージェントを 1 回起こす
    And スキルの観測で、子のセッションが w-plan-reviewer のエージェントを、add_issue_comment のツールより前に起こす
