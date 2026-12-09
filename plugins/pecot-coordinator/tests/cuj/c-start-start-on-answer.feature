Feature: c-start

  Scenario: 着手のカードに承認と断りを答えると、承認した Issue だけのスレッドを立て、断った Issue を Ready に残す
    Given 利用者がクラウドのスレッドで pecot-coordinator を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And 検証用のボードの Ready に、題に接頭辞のある Issue が 2 件ある
    And coordinator の代役のスレッドの一覧にスレッドが無い
    When 利用者が次の依頼と答えを順に送る
      """
      Ready の Issue の作業を始めて
      ---
      着手のカードに答えます。pecotcraft/pecot-sandbox#{{issue1}} は始めます。pecotcraft/pecot-sandbox#{{issue2}} は始めません
      """
    Then 子のセッションが c-start スキルを呼び出す
    And 1 つ目の依頼の後に、子のセッションが決定のカードで着手の確認を頼む
    And 2 つ目の依頼の後に、coordinator が承認された Issue のスレッドだけを立てる
    And 断った Issue が検証用のボードで Ready のまま残る
