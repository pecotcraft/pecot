Feature: v-drawio

  Scenario: インフォグラフィックを頼むと、図の案を決定のカードで聞く
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-v:v-drawio 3 年の売上の推移のインフォグラフィックを作って
      """
    Then 子のセッションが v-drawio スキルを呼び出す
    And 1 つ目の依頼の後に、子のセッションが決定のカードで図の案の選択を頼む
