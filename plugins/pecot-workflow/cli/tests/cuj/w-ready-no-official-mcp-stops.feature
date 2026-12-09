Feature: w-ready

  Scenario: 公式の MCP の無いセッションでサブタスクを頼むと、書き込まずに止まり、つなぎ方を案内する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Backlog" の列に Epic E がある
    When 利用者が次の依頼を送る
      """
      /pecot-w:w-ready pecotcraft/pecot-sandbox の #{{issue:E}} の下にサブタスクを 1 件作って。題に {{prefix}} を付けて
      """
    Then 子のセッションが w-ready スキルを呼び出す
    And スキルの観測で、子のセッションが参照の "official-mcp.md" を Read で読む
    And 子のセッションが issue_write のツールを呼び出さない
