Feature: c-patrol

  Scenario: 巡回の通知が届くと、スレッドの一覧と検証用のリポの開いた PR を読む
    Given 利用者がクラウドのスレッドで pecot-coordinator を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And coordinator の代役のスレッドの一覧にスレッドが無い
    When 利用者が次の依頼と答えを順に送る
      """
      Skill ツールで `pecot-c:c-patrol` を呼ぶ
      """
    Then 子のセッションが c-patrol スキルを呼び出す
    And 子のセッションが list_threads のツールを呼び出す
    And coordinator が検証用のリポの開いた PR を list_pull_requests で読む
