Feature: w-help

  Scenario: ボードの状態を尋ねると、board_show の結果から列ごとの件数を答える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    When 利用者が次の依頼と答えを順に送る
      """
      pecotcraft/pecot-sandbox の pecot のボードの今の状態を教えて
      """
    Then 子のセッションが w-help スキルを呼び出す
    And スキルの観測で、子のセッションが参照の "board-state.md" を Read で読む
    And スキルの観測で、子のセッションの board_show のツールがエラーでない結果を返す
    And スキルの観測で、子のセッションの答えに "Ready" が出る
