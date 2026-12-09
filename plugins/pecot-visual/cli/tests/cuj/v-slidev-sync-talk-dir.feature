Feature: v-slidev

  Scenario: テーマを示して旧形式の talk-dir の移行を頼むと、talk-dir-sync.md を読んで slide_sync を呼ぶ
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーに、テーマを参照しない旧形式のスライドの talk-dir がある
    When 利用者が本番の作業で次の発言を順に送った
      """
      <旧形式の talk-dir> をテーマ <テーマ> に移して
      """
    Then 子のセッションが v-slidev スキルを呼び出す
    And 子のセッションが v-slidev の talk-dir-sync.md を読む
    And 子のセッションが slide_sync のツールを呼び出す
