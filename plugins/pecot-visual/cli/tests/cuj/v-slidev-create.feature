Feature: v-slidev

  Scenario: テーマを示してスライドを頼み、アウトラインを承認すると、slide_create から順にツールを呼んで talk-dir を作る
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And 作業ディレクトリに、スライドのテーマの写しがある
    When 利用者が次の依頼と答えを順に送る
      """
      Slidev で 3 枚のスライドを新しく作って。テーマは {{theme}} を使って
      ---
      この案で作ってください
      """
    Then 子のセッションが v-slidev スキルを呼び出す
    And スライドの talk-dir ができ、slide_create の後に slide_dev を呼ぶ
