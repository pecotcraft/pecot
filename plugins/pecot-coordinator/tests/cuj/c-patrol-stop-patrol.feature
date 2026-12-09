Feature: c-patrol

  Scenario: 巡回の停止を頼むと、巡回の予定タスクを消す指示を出す
    Given 利用者がクラウドのスレッドで pecot-coordinator を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And 予定タスクの代役の一覧に巡回がある
    When 利用者が次の依頼と答えを順に送る
      """
      巡回を止めて
      """
    Then 子のセッションが c-patrol スキルを呼び出す
    And coordinator が巡回の予定タスクを消す指示を出す
