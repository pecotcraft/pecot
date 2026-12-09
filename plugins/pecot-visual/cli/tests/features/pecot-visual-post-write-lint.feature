@e2e
Feature: pecot-visual

  Scenario: talk-dir の pages のページへの Write で PostToolUse のフックを動かすと、pecot-visual のツールをエラー無く呼ぶ
    Given 流す先に手元のディレクトリを使う
    And 手元のディレクトリに、テーマを参照するスライドの talk-dir がある
    When talk-dir の pages に次のページを Write した入力で、pecot-visual の PostToolUse のフックを build したサーバに対して動かす
      """
      ---
      layout: plain
      heading: 確かめのページ
      ---

      本文です。
      """
    Then pages へ書いた後、PostToolUse のフックが pecot-visual のツールをエラー無く呼ぶ
