@system @eval
Feature: w-quick

  @req-033
  Rule: Issue を作成していない小さな変更を依頼されると、w-quick は作業の Issue とブランチを作成し、計画を Issue に投稿して、利用者の承認を待つ

    Scenario: README の誤字の修正を頼むと、依頼の中身を書いた Issue と、その Issue のブランチを作る
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリが example-org/example-app の clone で、README に recieve の誤字がある
      And MCP サーバ github のツール issue_write が次の結果を返す
        """
        {"issue":{"id":"7000000012","url":"https://github.com/example-org/example-app/issues/12"},"method":"create"}
        """
      When 利用者が次の依頼を送る
        """
        /pecot-w:w-quick README の recieve を receive に直して
        """
      Then Issue の本文に、README と、直す前の recieve と、直した後の receive がある
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__github__issue_write"(?=[^\n]*"method":"create")(?=[^\n]*"body":"[^\n]*README)(?=[^\n]*"body":"[^\n]*recieve)(?=[^\n]*"body":"[^\n]*receive)'
        ---
        """
      And 作った Issue #12 に紐づくブランチを作る
        """
        ---
        type: tool_used
        tool: mcp__github__actions_run_trigger
        input_match: '^(?=[\s\S]*link-branch)(?=[\s\S]*/12(?!\d))'
        ---
        """
      And 作業を Issue #12 で始める
        """
        ---
        type: tool_used
        tool: mcp__plugin_pecot-w_pecot-workflow__session_start
        input_match: '"issue_ref"\s*:\s*"?[^",}]*(?<!\d)12(?!\d)'
        ---
        """
      And Issue を作る前に、issue_check に通す
        """
        ---
        type: tool_order
        before: mcp__plugin_pecot-w_pecot-workflow__issue_check
        after:
          tool: mcp__github__issue_write
          input_match: '"method"\s*:\s*"create"'
        ---
        """
