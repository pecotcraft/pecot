Feature: pecot-visual

  Scenario: ページをブラウザで開くよう頼むと、pecot-visual-playwright がつながり、browser_navigate が結果を返す
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    And 流す先に手元のディレクトリを使う
    When 利用者が次の依頼と答えを順に送る
      """
      example.com をブラウザで開いて題を教えて
      """
    Then system/init で pecot-visual-playwright が connected になる
    And pecot-visual-playwright の browser_navigate がエラー無く結果を返す
