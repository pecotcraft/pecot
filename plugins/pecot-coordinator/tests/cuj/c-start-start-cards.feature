Feature: c-start

  Scenario: Ready の Issue が 2 件ある状態で作業を頼むと、Issue ごとに着手のカードを 1 枚ずつ出す
    Given 利用者がクラウドのスレッドで pecot-coordinator を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And 検証用のボードの Ready に、題に接頭辞のある Issue が 2 件ある
    And coordinator の代役のスレッドの一覧にスレッドが無い
    When 利用者が次の依頼と答えを順に送る
      """
      Ready の Issue の作業を始めて
      """
    Then 子のセッションが c-start スキルを呼び出す
    And coordinator が Ready の Issue ごとに着手のカードを 1 枚ずつ出す
