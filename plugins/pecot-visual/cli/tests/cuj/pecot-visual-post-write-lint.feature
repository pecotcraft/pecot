Feature: pecot-visual

  Scenario: talk-dir の pages にページを書くと、PostToolUse のフックが pecot-visual のツールをエラー無く呼ぶ
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And 作業ディレクトリに、テーマを参照するスライドの talk-dir の deck がある
    When 利用者が次の依頼と答えを順に送る
      """
      deck の talk-dir の pages に、pecot の紹介のページを 1 枚書いて
      """
    Then pages へ書いた後、PostToolUse のフックが pecot-visual のツールをエラー無く呼ぶ
