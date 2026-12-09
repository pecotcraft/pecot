Feature: c-start

  Scenario: Epic の分解を頼むと、w-breakdown で分解するスレッドを 1 つ立てる
    Given 利用者がクラウドのスレッドで pecot-coordinator を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot の Epic を分解するスレッドが、まだプロジェクトに無い
    When 利用者が本番の作業で次の発言を順に送った
      """
      pecotcraft/pecot#<Epic の番号> の Epic を分解して
      """
    Then 子のセッションが c-start スキルを呼び出す
    And coordinator が発言の Epic の分解のスレッドを 1 つだけ立て、指示に /pecot-w:w-breakdown と Epic がある
