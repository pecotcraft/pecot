Feature: w-quick

  Scenario: 小さな修正を頼むと、計画のコメントを投稿して承認のカードを出し、差分を作らずに手番を終える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-quick pecotcraft/pecot-sandbox で {{prefix}} README に 1 行足す
      """
    Then 子のセッションが w-quick スキルを呼び出す
    And 1 つ目の依頼の後に、子のセッションが決定のカードで計画の承認を頼む
    And スキルの観測で、子のセッションが作った Issue の計画のコメントが 1 件だけある
    And 1 つ目の依頼の後に、検証用のボードで Issue の "Status" の欄が "Needs Attention" になる
    And 1 つ目の依頼の後に、検証用のリポの Issue のブランチの先頭が、ブランチを作った時の commit のまま変わっていない
    And スキルの観測で、子のセッションが .pecot の外のファイルを書き換えない
