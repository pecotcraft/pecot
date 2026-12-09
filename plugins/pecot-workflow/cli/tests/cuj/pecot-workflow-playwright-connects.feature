Feature: pecot-workflow

  Scenario: ページをブラウザで開くよう頼むと、pecot-workflow-playwright のサーバがつながり、ページを開く
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    When 利用者が次の依頼と答えを順に送る
      """
      https://example.com をブラウザで開いて、ページの題を教えてください
      """
    Then system/init で pecot-workflow-playwright が connected になる
    And サーバの接続の確かめで、browser_navigate のツールの結果に "Example Domain" が含まれる
