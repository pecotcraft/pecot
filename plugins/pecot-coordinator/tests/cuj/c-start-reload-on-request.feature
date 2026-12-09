Feature: c-start

  Scenario: もう一度 c-start を呼ぶよう頼むと、2 つ目の依頼でもボードを読み直す
    Given 利用者がクラウドのスレッドで pecot-coordinator を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot のボードに Ready の Issue がある
    When 利用者が本番の作業で次の発言を順に送った
      """
      Ready の Issue の作業を始めて
      ---
      もう一度 Skill ツールで `pecot-c:c-start` を呼んでください
      """
    Then 子のセッションが c-start スキルを呼び出す
    And 2 つ目の依頼の後にも、coordinator が c-start を呼び出してボードを読み直す
