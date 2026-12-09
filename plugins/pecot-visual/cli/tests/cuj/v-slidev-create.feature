Feature: v-slidev

  Scenario: テーマを示してスライドを頼み、アウトラインを承認すると、slide_create から順にツールを呼んで talk-dir を作る
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーから、スライドのテーマを git の URL か手元のパスで参照できる
    When 利用者が本番の作業で次の発言を順に送った
      """
      Slidev で 3 枚のスライドを新しく作って。テーマは <テーマ> を使って
      ---
      この案で作ってください
      """
    Then 子のセッションが v-slidev スキルを呼び出す
    And slide_create がエラー無く talk-dir を作り、その後に slide_dev を呼ぶ
