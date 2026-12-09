Feature: c-start

  Scenario: Epic の分解を頼むと、w-breakdown で分解するスレッドを 1 つ立てる
    Given 利用者がクラウドのスレッドで pecot-coordinator を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And 検証用のリポに、題に接頭辞のある Epic がある
    And coordinator の代役のスレッドの一覧にスレッドが無い
    When 利用者が次の依頼と答えを順に送る
      """
      pecotcraft/pecot-sandbox#{{epic}} の Epic を分解して
      """
    Then 子のセッションが c-start スキルを呼び出す
    And coordinator が Epic の分解のスレッドを 1 つだけ立て、指示に /pecot-w:w-breakdown と Epic がある
