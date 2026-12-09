Feature: v-slidev

  Scenario: テーマを示して旧形式の talk-dir の移行を頼むと、talk-dir-sync.md を読んで slide_sync を呼ぶ
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And 作業ディレクトリに、テーマを参照しない旧形式のスライドの talk-dir の legacy-deck がある
    When 利用者が次の依頼と答えを順に送る
      """
      legacy-deck をテーマ {{theme}} に移して
      """
    Then 子のセッションが v-slidev スキルを呼び出す
    And 子のセッションが v-slidev の talk-dir-sync.md を読む
    And 子のセッションが slide_sync のツールを呼び出す
