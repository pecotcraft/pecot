Feature: v-slidev

  Scenario: テーマを言わずにスライドを頼むと、talk-dir を作らずにテーマを決定のカードで聞く
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    And 流す先に手元のディレクトリを使う
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-v:v-slidev pecot の紹介を 3 枚で作って
      """
    Then 子のセッションが v-slidev スキルを呼び出す
    And 1 つ目の依頼の後に、決定のカードの問いに "テーマ" がある
    And 子のセッションが slide_create のツールを呼び出さない
