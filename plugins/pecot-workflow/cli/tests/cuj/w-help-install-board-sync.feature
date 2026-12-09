Feature: w-help

  Scenario: ボードの列を自動で直すワークフローを頼むと、同梱の雛形と同じ版の board-sync をリポに書き出す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And スキルの前提として、子のセッションの作業ディレクトリを git のリポにしてある
    When 利用者が次の依頼を送る
      """
      /pecot-w:w-help ボードの列を自動で直すワークフローを、このリポに追加したい
      """
    Then 子のセッションが w-help スキルを呼び出す
    And スキルの観測で、子のセッションが workflow_install のツールを "board-sync" を含む入力で呼び出す
    And スキルの観測で、子のセッションの作業ツリーの ".github/workflows/pecot-board-sync.yml" が、同梱の雛形と同じ版になっている
