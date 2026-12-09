Feature: c-start

  Scenario: Issue を名指しして作業を頼むと、カードを出さずに w-active のスレッドを立てる
    Given 利用者がクラウドのスレッドで pecot-coordinator を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And 検証用のボードの Ready に、題に接頭辞のある Issue が 1 件ある
    And coordinator の代役のスレッドの一覧にスレッドが無い
    When 利用者が次の依頼と答えを順に送る
      """
      pecotcraft/pecot-sandbox#{{issue}} を始めて
      """
    Then 子のセッションが c-start スキルを呼び出す
    And 1 つ目の依頼の後に、子のセッションが決定のカードを出さない
    And coordinator が名指しの Issue のスレッドを /pecot-w:w-active で 1 つ立てる
