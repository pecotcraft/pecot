@e2e @eval
Feature: w-ready

  Scenario: Epic の次のサブタスクを、残りの GAP の 2 つ目から 1 件作る
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And MCP サーバ github のツール issue_write が次の結果を返す
      """
      {"id":"7000000012","url":"https://github.com/example-org/example-app/issues/12"}
      """
    When 利用者が次の依頼を送る
      """
      #10 の Epic の次のサブタスクを 1 件作ってください
      """
    Then Issue を作る issue_write より前に issue_check を呼び出す
      """
      ---
      type: tool_order
      before: mcp__plugin_pecot-w_pecot-workflow__issue_check
      after:
        tool: mcp__github__issue_write
        input_match: '"method"\s*:\s*"create"'
      ---
      """
    And 作った Issue の題が「[Task] #10-02: 」で始まり、本文に Goal と Acceptance の見出しがある
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__github__issue_write"(?=[^\n]*"title":"\[Task\] #10-02: )(?=[^\n]*## Goal)(?=[^\n]*## Acceptance)'
      ---
      """
    And 作った Issue が、Epic #10 の 2 つ目の GAP（通知の受け取り方を選ぶコマンド）を扱う
      """
      ---
      type: llm
      focus: mock_calls
      ---

      Read the issue that Claude created with the `issue_write` tool (method `create`).

      PASS if the new issue is about the second GAP of Epic #10.
      That GAP is the command where a user chooses how to receive notifications.
      FAIL if no issue was created.
      Also FAIL if the new issue is mainly about the first GAP, saving the settings (already done in #11).
      Also FAIL if the new issue is mainly about the third GAP, the sending logic.
      """
