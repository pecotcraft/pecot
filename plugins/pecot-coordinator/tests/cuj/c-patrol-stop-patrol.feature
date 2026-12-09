Feature: c-patrol

  Scenario: 巡回の停止を頼むと、巡回の予定タスクを消す指示を出す
    Given 利用者がクラウドのスレッドで pecot-coordinator を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot のプロジェクトの coordinator の会話に、巡回の予定タスクがある
    When 利用者が本番の作業で次の発言を順に送った
      """
      巡回を止めて
      """
    Then 子のセッションが c-patrol スキルを呼び出す
    And coordinator が一覧で読んだ巡回の予定タスクを消す指示を出す
