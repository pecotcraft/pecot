Feature: pecot-workflow

  Scenario: ボードの状態を尋ねると、pecot-workflow のサーバがすべてのツールを出し、board_show が結果を返す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    When 利用者が次の依頼と答えを順に送る
      """
      pecotcraft/pecot-sandbox の pecot のボードの状態を見せてください
      """
    Then system/init で pecot-workflow が connected になる
    And サーバの接続の確かめで、system/init に定義書の pecot-workflow のツールがすべて並ぶ
    And サーバの接続の確かめで、board_show のツールがエラーでない結果を返す
