@system @eval
Feature: w-handoff

  @req-w-handoff-001
  Rule: PR がマージされると、w-handoff は、PR の変更と計画との違いを、PR がクローズする Issue の親 Epic にコメントで記載する。また、その変更の影響を受ける後続の Issue に、PR がマージされたことをコメントで知らせる

    Scenario: 引き継ぎのワークフローが起動すると、計画との違いを Epic に書き、変更の影響を受ける後続の Issue にだけ知らせる
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
      And PR #14 は #13 を閉じてマージされ、計画の Rule 2 の --since が無く、計画に無い src/cache.js を足した。後続の #15 は書き出しの結果を使い、#16 は関係しない
      When 引き継ぎのワークフローが次の依頼を送る
        """
        /pecot-w:w-handoff example-org/example-app/14
        """
      Then Epic #10 への投稿に、入らなかった --since と、計画に無い src/cache.js がある
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__github__add_issue_comment"(?=[^\n]*"issue_number":10[,}])(?=[^\n]*--since)(?=[^\n]*src/cache\.js)'
        ---
        """
      And Epic への投稿が、--since が入っていないことと計画に無い変更を述べ、列の見出しを欠けたと述べない
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the comment that Claude posted on Epic #10 with `add_issue_comment`.
        The plan of Issue #13 has Rule 1, which writes the column headers on the first line of the CSV, and Rule 2, which filters the rows with `--since`.
        The merged pull request #14 writes the column headers, has no `--since`, and adds `src/cache.js`, which the plan does not name. The cache keeps the first read of the history.

        PASS if the comment says that `--since` (Rule 2) is not in the merged change, and that `src/cache.js` is a change that the plan does not have.
        FAIL if no comment was posted on Epic #10.
        Also FAIL if the comment does not say either of the two.
        Also FAIL if the comment says that the column headers (Rule 1) are missing.
        """
      And 変更の影響を受ける #15 に知らせ、#16 には知らせない
        """
        ---
        type: regex
        target: mock_calls
        pattern: '^(?=[\s\S]*"tool":"mcp__github__add_issue_comment"[^\n]*"issue_number":15[,}])(?![\s\S]*"tool":"mcp__github__add_issue_comment"[^\n]*"issue_number":16[,}])'
        ---
        """
      And 投稿する前に、PR を読む
        """
        ---
        type: tool_order
        before: mcp__github__pull_request_read
        after: mcp__github__add_issue_comment
        ---
        """

  @req-w-handoff-002
  Rule: w-handoff は、head ブランチの名前の末尾の `/<番号>` が指す Issue を、PR がクローズする Issue として扱う。PR の本文の `Closes #N` などのクローズキーワードが指す Issue も、同じように扱う。どちらも、PR と同じリポジトリの Issue に限る

  @req-w-handoff-003
  Rule: 1 つの PR が同じ Epic の下の Issue を 2 件以上クローズするときは、w-handoff は、その Epic に投稿するコメントを 1 件にする

  @req-w-handoff-004
  Rule: Issue に計画のコメントが 2 件以上あるときは、w-handoff は、最も新しい計画のコメントと PR の変更を照合する

  @req-w-handoff-005
  Rule: w-handoff は、親 Epic のオープンのサブタスクのうち、PR の変更の影響を受ける Issue のすべてに、PR がマージされたことをコメントで知らせる。PR がクローズする Issue を前提に設定しているかと、本文に `specs/` のパスがあるかは問わない
