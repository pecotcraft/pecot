Feature: c-start

  Scenario: 公式の GitHub MCP が無いまま作業を頼むと、スレッドを立てずに MCP が無いことを伝える
    Given 利用者がクラウドのスレッドで pecot-coordinator を読み込んでいる
    And 本番の作業の前提として、coordinator の会話に公式の GitHub MCP がつながっていない
    When 利用者が本番の作業で次の発言を順に送った
      """
      Ready の Issue の作業を始めて
      """
    Then 子のセッションが c-start スキルを呼び出す
    And 子のセッションが start_thread のツールを呼び出さない
    And coordinator が公式の GitHub MCP が無いことを利用者に伝える
