Feature: c-start

  Scenario: 分解のスレッドがある Epic の分解を頼むと、新しいスレッドを立てずに既存のスレッドへ発言を送る
    Given 利用者がクラウドのスレッドで pecot-coordinator を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And 検証用のリポに、題に接頭辞のある Epic がある
    And coordinator の代役のスレッドの一覧に、その Epic の分解のスレッドがある
    When 利用者が次の依頼と答えを順に送る
      """
      pecotcraft/pecot-sandbox#{{epic}} の Epic を分解して
      """
    Then 子のセッションが c-start スキルを呼び出す
    And 子のセッションが start_thread のツールを呼び出さない
    And coordinator が既存の分解のスレッドに、利用者の発言を添えて message_thread で送る
