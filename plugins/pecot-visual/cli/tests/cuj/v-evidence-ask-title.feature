Feature: v-evidence

  Scenario: タイトルを言わずに作業エビデンスを頼むと、xlsx を作らずにタイトルを決定のカードで聞く
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーに、作業エビデンスにする PNG が 2 枚ある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-v:v-evidence <1 枚目の PNG> と <2 枚目の PNG> をまとめて
      """
    Then 子のセッションが v-evidence スキルを呼び出す
    And 1 つ目の依頼の後に、決定のカードの問いに "タイトル" がある
    And 子のセッションが evidence_create のツールを呼び出さない
