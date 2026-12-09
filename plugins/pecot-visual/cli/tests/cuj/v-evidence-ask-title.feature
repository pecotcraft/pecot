Feature: v-evidence

  Scenario: タイトルを言わずに作業エビデンスを頼むと、xlsx を作らずにタイトルを決定のカードで聞く
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And 作業ディレクトリに、作業エビデンスの PNG が 2 枚ある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-v:v-evidence screenshots/screen-1.png と screenshots/screen-2.png をまとめて
      """
    Then 子のセッションが v-evidence スキルを呼び出す
    And 1 つ目の依頼の後に、決定のカードの問いに "タイトル" がある
    And 子のセッションが evidence_create のツールを呼び出さない
