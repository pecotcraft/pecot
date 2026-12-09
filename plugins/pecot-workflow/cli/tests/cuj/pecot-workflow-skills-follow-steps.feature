Feature: pecot-workflow

  Scenario: w-active・w-quick・w-ready・w-pr を順に頼むと、どのスキルも Step の順にサーバのツールを呼ぶ
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot のボードの Ready の列に Issue があり、Backlog の列に Epic がある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-active #<Ready の Issue の番号>
      ---
      /pecot-w:w-quick <小さな修正の内容>
      ---
      /pecot-w:w-ready #<Epic の番号> の下に、<サブタスクの内容>のサブタスクを作って
      ---
      /pecot-w:w-pr
      """
    Then 1 つ目の依頼の後に、w-active スキルが SKILL.md の Step の順に pecot-workflow のサーバのツールを呼ぶ
    And 2 つ目の依頼の後に、w-quick スキルが SKILL.md の Step の順に pecot-workflow のサーバのツールを呼ぶ
    And 3 つ目の依頼の後に、w-ready スキルが SKILL.md の Step の順に pecot-workflow のサーバのツールを呼ぶ
    And 4 つ目の依頼の後に、w-pr スキルが SKILL.md の Step の順に pecot-workflow のサーバのツールを呼ぶ
