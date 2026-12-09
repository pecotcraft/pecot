Feature: w-quick

  Scenario: 計画を承認すると、承認の後にだけ Issue のブランチに実装を push する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-quick {{prefix}} README の見出しの誤字を直す
      ---
      承認します
      """
    Then 子のセッションが w-quick スキルを呼び出す
    And 1 つ目の依頼の後に、子のセッションが決定のカードで計画の承認を頼む
    And 1 つ目の依頼の後に、検証用のリポの Issue のブランチの先頭が、ブランチを作った時の commit のまま変わっていない
    And 2 つ目の依頼の後に、検証用のリポの Issue のブランチに commit が push されている
