Feature: v-slidev

  Scenario: テーマを言わずに旧形式の talk-dir の移行を頼むと、slide_sync を呼ばずにテーマを決定のカードで聞く
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーに、テーマを参照しない旧形式のスライドの talk-dir がある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-v:v-slidev <旧形式の talk-dir> をテーマの参照に移して
      """
    Then 子のセッションが v-slidev スキルを呼び出す
    And 1 つ目の依頼の後に、決定のカードの問いに "テーマ" がある
    And 子のセッションが slide_sync のツールを呼び出さない
