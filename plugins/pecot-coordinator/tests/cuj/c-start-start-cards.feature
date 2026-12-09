Feature: c-start

  Scenario: Ready の Issue が 2 件ある状態で作業を頼むと、Issue ごとに着手のカードを 1 枚ずつ出す
    Given 利用者がクラウドのスレッドで pecot-coordinator を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot のボードに、まだスレッドの無い Ready の Issue が 2 件以上ある
    When 利用者が本番の作業で次の発言を順に送った
      """
      Ready の Issue の作業を始めて
      """
    Then 子のセッションが c-start スキルを呼び出す
    And coordinator が 2 件以上の Ready の Issue に、Issue ごとに着手のカードを 1 枚ずつ出す
