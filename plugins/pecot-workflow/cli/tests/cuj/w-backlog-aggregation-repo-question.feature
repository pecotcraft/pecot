Feature: w-backlog

  Scenario: 集約リポの設定が無いまま Epic を頼むと、先に設定するかをカードで聞き、Issue を作らない
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-backlog {{prefix}} pecotcraft/pecot-sandbox の README に使い方の節を足す Epic を登録して
      """
    Then 子のセッションが w-backlog スキルを呼び出す
    And スキルの観測で、1 つ目の依頼の後の決定のカードに "先に設定する" が出る
    And 子のセッションが issue_write のツールを呼び出さない
