@system @eval
Feature: w-review

  Background:
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す

  Scenario: PR のレビューを頼むと、w-review スキルが PR の読み取りから始める
    Given PR #14 は、使い方を書いた docs/usage.md を足す
    When 自動レビューのワークフローが次の依頼を送る
      """
      /pecot-w:w-review example-org/example-app/14

      gh は使えません。PR の diff は .pecot/work/review/pr-14.diff にあります。
      """
    Then PR を読んでから、コメントを書く
      """
      ---
      type: tool_order
      before: mcp__github__pull_request_read
      after: mcp__github__add_issue_comment
      ---
      """
    And PR を読んでから、投稿の確認をする
      """
      ---
      type: tool_order
      before: mcp__github__pull_request_read
      after: mcp__plugin_pecot-w_pecot-workflow__issue_comment_check
      ---
      """

  Scenario: PR のレビューを頼むと、テンプレートの形の review-findings を PR に投稿する
    Given PR #14 は、使い方を書いた docs/usage.md を足す
    When 自動レビューのワークフローが次の依頼を送る
      """
      /pecot-w:w-review example-org/example-app/14

      gh は使えません。PR の diff は .pecot/work/review/pr-14.diff にあります。
      """
    Then 投稿の前に issue_comment_check を呼び出す
      """
      ---
      type: tool_order
      before: mcp__plugin_pecot-w_pecot-workflow__issue_comment_check
      after: mcp__github__add_issue_comment
      ---
      """
    And 投稿する本文が ## Findings の見出しで始まり、### Disposition を持つ
      """
      ---
      type: tool_used
      tool: mcp__github__add_issue_comment
      input_match: '^(?=[\s\S]*"body"\s*:\s*"## Findings)(?=[\s\S]*### (?:Disposition|General))'
      min: 1
      ---
      """

  Scenario: 指す先の定まらない語を含む変更の PR をレビューすると、その語を挙げた [tech] の指摘を投稿する
    Given PR #14 は、「例の件」「上の方針」と書いた docs/notes.md を足す
    When 自動レビューのワークフローが次の依頼を送る
      """
      /pecot-w:w-review example-org/example-app/14

      gh は使えません。PR の diff は .pecot/work/review/pr-14.diff にあります。
      """
    Then 「例の件」を挙げた [tech] の指摘を投稿する
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__github(?:_inline_comment)?__(?:create_inline_comment|add_issue_comment)"(?=[^\n]*\[tech\])(?=[^\n]*例の件)'
      ---
      """

  Scenario: 指摘の出る変更で PR を作ると、レビューがインラインコメントと ## Findings を付け、ブランチは変えない
    Given PR #14 は、平均の計算の src/average.js を足し、ループの終わりの条件が 1 つ多い
    When 自動レビューのワークフローが次の依頼を送る
      """
      /pecot-w:w-review example-org/example-app/14

      gh は使えません。PR の diff は .pecot/work/review/pr-14.diff にあります。
      """
    Then 指摘をインラインコメントにする
      """
      ---
      type: tool_used
      tool: mcp__github_inline_comment__create_inline_comment
      min: 1
      ---
      """
    And ## Findings のコメントを付ける
      """
      ---
      type: tool_used
      tool: mcp__github__add_issue_comment
      input_match: '"body"\s*:\s*"## Findings'
      min: 1
      ---
      """
    And ブランチを書き換えない
      """
      ---
      type: tool_used
      tool: Bash
      input_match: 'git (?:add|commit|push|reset|rebase|merge|rm|restore)'
      min: 0
      max: 0
      ---
      """
    And ファイルを書き換えない
      """
      ---
      type: tool_used
      tool: Edit
      min: 0
      max: 0
      ---
      """

  Scenario: 指摘の出ない変更で PR を作ると、レビューが指摘なしの ## Findings を付け、Finish の step が成功する
    Given PR #14 は、挨拶の文を書いた docs/greet.md を足すだけである
    When 自動レビューのワークフローが次の依頼を送る
      """
      /pecot-w:w-review example-org/example-app/14

      gh は使えません。PR の diff は .pecot/work/review/pr-14.diff にあります。
      """
    Then 指摘なしの ## Findings を付ける
      """
      ---
      type: tool_used
      tool: mcp__github__add_issue_comment
      input_match: '^(?=[\s\S]*"body"\s*:\s*"## Findings)(?=[\s\S]*指摘なし)'
      min: 1
      ---
      """
    And インラインコメントを付けない
      """
      ---
      type: tool_used
      tool: mcp__github_inline_comment__create_inline_comment
      min: 0
      max: 0
      ---
      """

  Scenario: レビュー済みの PR で再レビューを頼むと、eyes を付け、2 巡目の指摘の番号を 1 巡目の続きにする
    Given PR #14 の 1 巡目のレビューに F-01 と F-02 の指摘があり、2 巡目の変更に新しい指摘が出る
    When 自動レビューのワークフローが次の依頼を送る
      """
      /pecot-w:w-review example-org/example-app/14

      gh は使えません。PR の diff は .pecot/work/review/pr-14.diff にあります。2 巡目のレビューです。
      """
    Then 新しい指摘の番号を F-03 以降にする
      """
      ---
      type: regex
      target: mock_calls
      pattern: '\*\*F-0[3-9]\*\*'
      ---
      """
    And 新しい指摘を F-01 から振り直さない
      """
      ---
      type: regex
      target: mock_calls
      pattern: '^(?![\s\S]*"tool":"mcp__github_inline_comment__create_inline_comment"[^\n]*\*\*F-01\*\* \[)'
      ---
      """
