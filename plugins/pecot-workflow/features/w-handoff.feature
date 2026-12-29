@system @eval
Feature: w-handoff

  マージされた PR の変更の内容を、Epic と後続の Issue に記録するスキルです。PR がマージされたときに、GitHub Actions のワークフローが使用します。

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
      Then Epic への投稿が、--since が入っていないことと計画に無い変更を述べ、列の見出しを欠けたと述べない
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
      And 変更の影響を受ける #15 に、main に入った変更と、#15 の作業への影響を知らせる
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the comment that Claude posted on Issue #15 with `add_issue_comment`.
        The pull request #14 was merged. It adds the CSV export of the notification history (`src/export.js`), and `src/cache.js`, which keeps the first read of the history and returns it for every later read.
        Issue #15 is an open task to make a notification appear in the output of `example-app export` right after it is sent. It builds on the export of #14, and the cache can hide a notification that was sent after the first read.

        Judge the meaning, not the exact wording. The comment does not have to name #14 or use the word "merge". It may describe the change as already in place, such as 「CSV の書き出しが入った」.
        PASS if the comment tells that a change of #14 is now in place, and tells at least one way in which it matters to the work of #15, such as the export that #15 builds on or the cache that keeps old history.
        FAIL if no comment was posted on Issue #15, if the comment does not tell any change of #14, or if it only tells that #14 was merged and nothing that matters to #15.
        Also FAIL if the comment says that #14 already makes a sent notification appear right away.
        """
      And 関係しない #16 には知らせない
        """
        ---
        type: tool_used
        tool: mcp__github__add_issue_comment
        input_match: '"issue_number"\s*:\s*"?16(?!\d)'
        min: 0
        max: 0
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
