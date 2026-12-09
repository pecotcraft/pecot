Feature: pecot-workflow

  Scenario: ライブラリの文書を context7 で調べるよう頼むと、context7 のサーバがつながり、ライブラリの ID を返す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    When 利用者が次の依頼と答えを順に送る
      """
      vitest のドキュメントを context7 で調べてください
      """
    Then system/init で context7 が connected になる
    And サーバの接続の確かめで、resolve-library-id のツールの結果に "/vitest-dev/vitest" が含まれる
