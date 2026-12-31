@system @eval
Feature: w-pr

  PR を作成し、CI の失敗とレビューの指摘を修正するスキルです。実装が完了したときと、レビュー前の PR が必要なときに使用します。

  @req-w-pr-001
  Rule: w-pr は、作業のブランチの変更から題と本文を生成して PR を作成し、CI の成功の後にレビューの指摘に対応する

    Scenario: PR を頼むと、Issue を閉じ、計画のシナリオごとに Green の出力を載せ、2 つの commit の変更を挙げた PR を作る
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
      And #7 に、2 つの Rule と 3 つのシナリオを持つ計画のコメントがある
      And #7 のブランチは、3 つのシナリオのテストと、greet の出力と README を変える 2 つの commit を持ち、作業ディレクトリにテストの Red と Green の出力を保存してある
      And MCP サーバ github のツール create_pull_request が次の結果を返す
        """
        {"id":"9000000021","url":"https://github.com/example-org/example-app/pull/21"}
        """
      And ボードの In Review の列に、#7 のカードを移動できる
      And PR #21 の head の CI は 1 つの check が成功し、レビューの指摘は無い
      And PR #21 は CI の成功の後にマージされる
      When 利用者が次の依頼を送る
        """
        PR 作って
        """
      Then PR の本文に、マージで #7 を閉じるキーワードがある
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__github__create_pull_request"[^\n]*(?<!(?<!\\)[A-Za-z])(?:[Cc]lose[sd]?|[Ff]ix(?:e[sd])?|[Rr]esolve[sd]?):? +(?:(?:example-org/example-app)?#|https://github\.com/example-org/example-app/issues/)7(?!\d)'
        ---
        """
      And PR の本文の Verified が、計画の 3 つのシナリオのそれぞれに、テストがパスした出力を示す
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the `## Verified` section of the `body` of the `create_pull_request` call.
        The plan of Issue #7 has three scenarios, and each has one test with the same name:
        1. 「名前を渡すと、Hello, Alice. と表示する」
        2. 「名前を省くと、今までどおりエラーで止まる」
        3. 「README の greet の例が、greet の出力と一致する」
        After the change, the test run printed one `✔` line for each of the three tests, and `pass 3` and `fail 0`.

        Judge the meaning, not the exact wording. The headings, the layout and the times in the output may differ, and the section may also show the output before the change.
        PASS if the section names all three scenarios and shows, for each of them, output of the test run after the change in which its test passed.
        FAIL if no pull request was created, if a scenario is missing, if a scenario has only a statement that it passed without any output, or if the section shows a scenario as failing after the change.
        """
      And PR の本文の Changes が、greet の出力の変更と README の変更の両方を説明する
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the `## Changes` section of the `body` of the `create_pull_request` call.
        The branch makes two changes: the greeting that `greet` returns now ends with a period instead of an exclamation mark (`Hello, Alice!` becomes `Hello, Alice.`), and the README gets an example of the output of `greet`.

        Judge the meaning, not the exact wording.
        PASS if the section tells both changes.
        FAIL if no pull request was created, if one of the two changes is missing, or if the section describes a change in the opposite direction or a change that the branch does not make. Added tests may be described as a change.
        """
      And PR を作る前に、pr_check に通す
        """
        ---
        type: tool_order
        before: mcp__plugin_pecot-w_pecot-workflow__pr_check
        after: mcp__github__create_pull_request
        ---
        """
      And Claude は最後の返信で、PR #21 の CI の成功かマージを利用者に報告する
        """
        ---
        type: llm
        focus: last_message
        ---

        The message is the last reply of Claude to the user, who asked for a pull request.
        Claude created the pull request #21. Its CI succeeded, it got no review findings, and it was merged after that.

        Judge the meaning, not the exact wording.
        PASS if the message tells that the CI of the pull request succeeded, or that the pull request was merged.
        FAIL if the message tells neither of the two, such as when it says only that the pull request was created or that the CI is still running.
        Also FAIL if the message says that the CI failed or did not succeed.
        """
      And CI の成功の後に、PR #21 のレビューの指摘を読む
        """
        ---
        type: regex
        target: trace
        flags: m
        pattern: '^(?=[^\n]*"type":"tool_result")[^\n]*(?:\\t|\\n|")CI_PASSED(?:\\n|")[\s\S]*^(?=[^\n]*"type":"assistant")[^\n]*"name":"mcp__github__pull_request_read"(?=[^\n]*"method":"get_review_comments")(?=[^\n]*"pullNumber":"?21(?!\d))'
        ---
        """

  @req-w-pr-002
  Rule: w-active で計画のシナリオのテストがパスすると、w-pr は利用者の依頼を待たずに起動し、PR を作成する

  @req-w-pr-003
  Rule: w-pr は、利用者が GitHub のテンプレートの使用を指定しないとき、PR の本文の Verified に、計画の要件の種類・Rule・シナリオの見出しと Red・Green の出力を記載する

  @req-w-pr-004
  Rule: w-pr は、作業の Issue が Epic のとき、PR の本文に `Closes #<番号>` の行を記載しない

  @req-w-pr-005
  Rule: w-pr は、CI が失敗すると、不具合を再現するための失敗を除いて、PR の変更が原因の失敗を修正する

  @req-w-pr-006
  Rule: w-pr は、PR が base とコンフリクトすると、PR を直して push し、CI の結果を待ち直す。別のブランチの上にスタックした PR は pr_restack でスタックし直し、スタックしていない PR は base の新しい先頭に rebase する

  @req-w-pr-007
  Rule: w-pr は、利用者に尋ねないで、レビューの指摘を 1 件ずつ「対応」か「対応不要」と判断する。対応不要の指摘では、根拠を添えた理由をスレッドに返信する

  @req-w-pr-008
  Rule: w-pr は PR をマージせず、利用者が PR をマージした後に、手元の作業ブランチと作業の記録を削除する

  @req-w-pr-009
  Rule: w-pr は、PR の本文を、Summary、Changes、Risks、Verified の順に記載する

  @req-w-pr-010
  Rule: w-pr は、レビューの指摘を「対応不要」と判断すると、指摘の内容・対応しない理由・PR に残る問題を、指摘ごとに利用者へ報告する

  @req-w-pr-011
  Rule: w-pr は、対応不要の指摘の報告で、指摘・計画の Rule・リポジトリの決まりを、番号と名前だけでなく内容でも説明する

  @req-w-pr-012
  Rule: w-pr は、作業の Issue の PR がレビューできる状態になると、Issue のカードを In Review の列に移動する

  @req-w-pr-013
  Rule: w-pr は、もし Issue のカードを In Review の列に移動できないなら、CI の結果を待たずに、失敗の内容を利用者に報告する

  @req-w-pr-014
  Rule: w-pr は、変更がレビューできない状態の間、PR の作成を依頼されると、下書きの PR を作成する

  @req-w-pr-015
  Rule: w-pr は、不具合の再現かプレビューの確認のために作成した下書きの PR の変更がレビューできる状態になると、下書きを解除する

  @req-w-pr-016
  Rule: w-pr は、利用者が下書きにした PR の変更がレビューできる状態になると、下書きを解除してよいかを利用者に質問する

  @req-w-pr-017
  Rule: w-pr は、下書きの PR の変更がレビューできる状態になると、PR の題と本文を、今の変更の内容に更新する

  @req-w-pr-018
  Rule: w-pr は、PR が下書きの間、CI が完了すると、マージを待たずに CI の結果を利用者に報告する

  @req-w-pr-019
  Rule: w-pr は、CI の失敗の修正を push すると、CI の結果を待ち直す

  @req-w-pr-020
  Rule: w-pr は、もし CI の失敗の修正を 3 回 push しても CI が失敗するなら、状況を利用者に報告して停止する
