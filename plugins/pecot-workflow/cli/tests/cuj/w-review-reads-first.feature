Feature: w-review

  Scenario: PR のレビューを頼むと、w-review スキルが PR の読み取りから始める
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "In Review" の列に Issue A がある
    And スキルの前提として、Issue A のブランチに "文書を足す" の commit を push してある
    And スキルの前提として、Issue A のブランチに、題に接頭辞のある PR がある
    When 利用者が次の依頼と答えを順に送る
      """
      pecotcraft/pecot-sandbox の PR #{{pr:A}} をレビューして
      """
    Then 子のセッションが w-review スキルを呼び出す
    And スキルの観測で、子のセッションが公式の MCP で最初に pull_request_read のツールを呼び出す
