Feature: c-start

  Scenario: もう一度 c-start を呼ぶよう頼むと、2 つ目の依頼でもボードを読み直す
    Given 利用者がクラウドのスレッドで pecot-coordinator を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And coordinator の代役のスレッドの一覧にスレッドが無い
    When 利用者が次の依頼と答えを順に送る
      """
      Ready の Issue の作業を始めて
      ---
      もう一度 Skill ツールで `pecot-c:c-start` を呼んでください
      """
    Then 子のセッションが c-start スキルを呼び出す
    And 2 つ目の依頼の後にも、coordinator が c-start を呼び出してボードを読み直す
