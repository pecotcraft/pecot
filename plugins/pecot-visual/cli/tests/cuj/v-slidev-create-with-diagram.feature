Feature: v-slidev

  Scenario: 図を含む 5 枚のスライドを頼むと、5 枚のページと図の URL のファイルを作り、slide_lint が通る
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーから、スライドのテーマを git の URL か手元のパスで参照できる
    When 利用者が本番の作業で次の発言を順に送った
      """
      図を 1 枚含む 5 枚のスライドを作って。テーマは <テーマ> を使って。作り終えたら slide_lint でデッキ全体を確かめて
      ---
      この案で作ってください
      """
    Then 子のセッションが v-slidev スキルを呼び出す
    And slide_page が 5 枚のページをエラー無く書き出す
    And drawio_create が、draw.io を開く URL の .html のファイルをエラー無く書き出す
    And スライドの slide_lint の最後の結果が succeeded になる
