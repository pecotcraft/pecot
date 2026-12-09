Feature: pecot-visual

  Scenario: talk-dir の pages にページを書くと、PostToolUse のフックが pecot-visual のツールをエラー無く呼ぶ
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーに、テーマを参照するスライドの talk-dir がある
    When 利用者が本番の作業で次の発言を順に送った
      """
      <talk-dir> の pages に、<内容> のページを 1 枚書いて
      """
    Then pages へ書いた後、PostToolUse のフックが pecot-visual のツールをエラー無く呼ぶ
