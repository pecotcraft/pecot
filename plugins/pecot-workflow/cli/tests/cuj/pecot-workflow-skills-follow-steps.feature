Feature: pecot-workflow

  Scenario: w-active・w-quick・w-ready・w-pr を順に頼むと、どのスキルも Step の順にサーバのツールを呼ぶ
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-active 題に {{prefix}} を含む Ready の Issue に着手してください
      ---
      /pecot-w:w-quick {{prefix}} README の誤字を直す
      ---
      /pecot-w:w-ready {{prefix}} README に使い方の節を足すサブタスクを作ってください
      ---
      /pecot-w:w-pr
      """
    Then 1 つ目の依頼の後に、w-active スキルが SKILL.md の Step の順に pecot-workflow のサーバのツールを呼ぶ
    And 2 つ目の依頼の後に、w-quick スキルが SKILL.md の Step の順に pecot-workflow のサーバのツールを呼ぶ
    And 3 つ目の依頼の後に、w-ready スキルが SKILL.md の Step の順に pecot-workflow のサーバのツールを呼ぶ
    And 4 つ目の依頼の後に、w-pr スキルが SKILL.md の Step の順に pecot-workflow のサーバのツールを呼ぶ
