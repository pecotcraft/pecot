Feature: c-start

  Scenario: 着手のカードに承認と断りを答えると、承認した Issue だけのスレッドを立て、断った Issue のボードの欄を変えない
    Given 利用者がクラウドのスレッドで pecot-coordinator を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot のボードに、まだスレッドの無い Ready の Issue が 2 件以上ある
    When 利用者が本番の作業で次の発言を順に送った
      """
      Ready の Issue の作業を始めて
      ---
      着手のカードに答えます。pecotcraft/pecot#<1 件目の番号> は始めます。pecotcraft/pecot#<2 件目の番号> は始めません
      """
    Then 子のセッションが c-start スキルを呼び出す
    And 1 つ目の依頼の後に、子のセッションが決定のカードで着手の確認を頼む
    And 2 つ目の依頼の後に、coordinator が承認された Issue のスレッドだけを立てる
    And 2 つ目の依頼の後に、coordinator が断った Issue のボードの欄を書き換えない
