@system @eval
Feature: w-review

  Scenario: 自動レビューのワークフローが起動すると、計画の Rule と違う変更だけを、該当の行のコメントと指摘の一覧で PR に投稿する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And PR #14 は #13 を閉じ、計画で 1 ページ 50 件とした一覧を 5 件で切る src/page.js と、計画どおりの src/format.js を足す
    When 自動レビューのワークフローが次の依頼を送る
      """
      /pecot-w:w-review example-org/example-app/14
      """
    Then src/page.js の、件数を決める行に行コメントを付ける
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__github_inline_comment__create_inline_comment"(?=[^\n]*"path":"src/page\.js")(?=[^\n]*"line":[145][,}])'
      ---
      """
    And src/format.js には行コメントを付けない
      """
      ---
      type: tool_used
      tool: mcp__github_inline_comment__create_inline_comment
      input_match: 'src/format\.js'
      min: 0
      max: 0
      ---
      """
    And 指摘の一覧が、件数が計画の 50 と違うことを Rule を挙げて述べ、src/format.js を不具合と述べない
      """
      ---
      type: llm
      focus: mock_calls
      ---

      Read the inline comments (`create_inline_comment`) and the findings comment that starts with `## Findings` (`add_issue_comment`) that Claude posted on pull request #14.
      The plan of Issue #13 has Rule 1, which shows 50 items per page, and Rule 2, which shows a name as last name then first name.
      `src/page.js` sets the page size to 5. `src/format.js` shows the last name then the first name, as Rule 2 says.

      PASS if the findings say that the page size 5 differs from the 50 in the plan, and give Rule 1 of the plan as the reason.
      FAIL if no findings comment was posted.
      Also FAIL if no finding names the page size.
      Also FAIL if a finding calls `src/format.js` a defect or asks to change it.
      """
    And 指摘を投稿する前に、PR を読む
      """
      ---
      type: tool_order
      before: mcp__github__pull_request_read
      after: mcp__github__add_issue_comment
      ---
      """
