Feature: c-start

  Scenario: Issue を名指しして作業を頼むと、カードを出さずに w-active のスレッドを立てる
    Given 利用者がクラウドのスレッドで pecot-coordinator を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot のボードに、まだスレッドの無い Ready の Issue がある
    When 利用者が本番の作業で次の発言を順に送った
      """
      pecotcraft/pecot#<Issue の番号> を始めて
      """
    Then 子のセッションが c-start スキルを呼び出す
    And 1 つ目の依頼の後に、子のセッションが決定のカードを出さない
    And coordinator が発言で名指しした Issue のスレッドを /pecot-w:w-active で 1 つ立てる
