Feature: pecot-workflow

  Scenario: .pecot の無い clone でスキルを使うと、SessionStart のフックが成功で終わる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドが clone したばかりの pecotcraft/pecot に .pecot が無い
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-help pecot の使い方を教えて
      """
    Then セッションの記録で、SessionStart のフックが 1 つ以上あり、どれも success で終わる
    And 子のセッションがエラー無く答える
