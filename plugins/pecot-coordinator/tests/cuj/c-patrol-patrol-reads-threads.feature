Feature: c-patrol

  Scenario: 巡回の通知が届くと、スレッドの一覧とボードのリポの開いた PR を読む
    Given 利用者がクラウドのスレッドで pecot-coordinator を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot のプロジェクトの coordinator の会話に、巡回の予定タスクの通知が届いた
    When 利用者が本番の作業で次の発言を順に送った
      """
      Skill ツールで `pecot-c:c-patrol` を呼ぶ
      """
    Then 子のセッションが c-patrol スキルを呼び出す
    And 子のセッションが list_threads のツールを呼び出す
    And coordinator が開いた PR を list_pull_requests で読む
