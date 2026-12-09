Feature: c-start

  Scenario: 公式の GitHub MCP が無いまま作業を頼むと、スレッドを立てずに MCP が無いことを伝える
    Given 利用者がクラウドのスレッドで pecot-coordinator を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And coordinator の代役のスレッドの一覧にスレッドが無い
    When 利用者が次の依頼と答えを順に送る
      """
      Ready の Issue の作業を始めて
      """
    Then 子のセッションが c-start スキルを呼び出す
    And 子のセッションが start_thread のツールを呼び出さない
    And coordinator が公式の GitHub MCP が無いことを利用者に伝える
