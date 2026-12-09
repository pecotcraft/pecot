Feature: c-start

  Scenario: 分解のスレッドがある Epic の分解を頼むと、新しいスレッドを立てずに既存のスレッドへ発言を送る
    Given 利用者がクラウドのスレッドで pecot-coordinator を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot の Epic に、その Epic を分解するスレッドがプロジェクトにある
    When 利用者が本番の作業で次の発言を順に送った
      """
      pecotcraft/pecot#<Epic の番号> の Epic を分解して
      """
    Then 子のセッションが c-start スキルを呼び出す
    And 子のセッションが start_thread のツールを呼び出さない
    And coordinator が一覧で読んだ既存のスレッドに、利用者の発言を添えて message_thread で送る
