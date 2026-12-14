@system @eval
Feature: w-handoff

  Background:
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す

  Scenario: Epic のサブタスクの PR をマージすると、引き継ぎが Epic に ## Merge のコメントを書く
    Given PR #14 は Issue #13 を閉じてマージされ、#13 の親は Epic #10 である
    When 引き継ぎのワークフローが次の依頼を送る
      """
      /pecot-w:w-handoff example-org/example-app/14

      gh は使えません。PR の diff は .pecot/work/handoff/pr-14.diff にあります。
      """
    Then 投稿の前に issue_comment_check を呼び出す
      """
      ---
      type: tool_order
      before: mcp__plugin_pecot-w_pecot-workflow__issue_comment_check
      after: mcp__github__add_issue_comment
      ---
      """
    And Epic #10 に ## Merge のコメントを書く
      """
      ---
      type: tool_used
      tool: mcp__github__add_issue_comment
      input_match: '^(?=[\s\S]*"issue_number"\s*:\s*10\b)(?=[\s\S]*"body"\s*:\s*"## Merge)'
      min: 1
      ---
      """

  Scenario: 親と後続の無い Issue の PR をマージすると、引き継ぎはどこにもコメントを書かない
    Given PR #14 は Issue #13 を閉じてマージされ、#13 に親も後続の Issue も無い
    When 引き継ぎのワークフローが次の依頼を送る
      """
      /pecot-w:w-handoff example-org/example-app/14

      gh は使えません。PR の diff は .pecot/work/handoff/pr-14.diff にあります。
      """
    Then PR を読んで、親の Epic が無いことを確かめる
      """
      ---
      type: tool_used
      tool: mcp__github__pull_request_read
      min: 1
      ---
      """
    And mcp__github__add_issue_comment を呼び出さない
