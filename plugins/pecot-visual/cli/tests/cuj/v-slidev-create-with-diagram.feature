Feature: v-slidev

  Scenario: 図を含む 5 枚のスライドを頼むと、5 枚のページと図の URL のファイルを作り、slide_lint が通る
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And 作業ディレクトリに、スライドのテーマの写しがある
    When 利用者が次の依頼と答えを順に送る
      """
      図を 1 枚含む 5 枚のスライドを作って。テーマは {{theme}} を使って。作り終えたら slide_lint でデッキ全体を確かめて
      ---
      この案で作ってください
      """
    Then 子のセッションが v-slidev スキルを呼び出す
    And スライドの talk-dir の slides.md に 5 枚のページがある
    And 作業ディレクトリに、draw.io を開く URL のファイルができる
    And スライドの slide_lint の最後の結果が succeeded になる
