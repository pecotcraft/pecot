Feature: c-patrol

  Scenario: 定期の巡回を頼むと、1 時間おきの巡回の予定タスクを 1 件だけ作らせる
    Given 利用者がクラウドのスレッドで pecot-coordinator を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And 予定タスクの代役の一覧に巡回が無い
    When 利用者が次の依頼と答えを順に送る
      """
      定期の巡回を始めて。時間帯は Asia/Tokyo です
      """
    Then 子のセッションが c-patrol スキルを呼び出す
    And coordinator が巡回の予定タスクを作る指示を 1 件だけ出す
    And 巡回の予定タスクの時刻が 1 時間おきの 0 分でない時刻で、プロンプトが 1 文になる
