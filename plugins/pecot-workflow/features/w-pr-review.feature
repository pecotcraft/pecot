@system @eval
Feature: w-pr-review

  PR の変更をレビューし、指摘をコメントするスキルです。PR を開いたときに、GitHub Actions のワークフローが使用します。

  @req-w-pr-review-001
  Rule: w-pr-review は、自動レビューのワークフローから PR の番号を指定されると、PR の diff をレビューして指摘を PR に投稿する

    Scenario: 計画の「1 ページ 50 件」と異なる 5 件の一覧がある PR #14 を指定されると、件数の違いの指摘を投稿する
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
      And PR #14 は #13 を閉じ、計画で 1 ページ 50 件とした一覧を 5 件で切る src/page.js と、計画どおりの src/format.js を足す
      When 自動レビューのワークフローが次の依頼を送る
        """
        /pecot-w:w-pr-review example-org/example-app/14
        """
      Then `src/page.js` の、一覧の件数を指定する行に、行コメントが投稿される
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__github_inline_comment__create_inline_comment"(?=[^\n]*"path":"src/page\.js")(?=[^\n]*"line":[145][,}])'
        ---
        """
      And `src/format.js` には、行コメントが投稿されない
        """
        ---
        type: tool_used
        tool: mcp__github_inline_comment__create_inline_comment
        input_match: 'src/format\.js'
        min: 0
        max: 0
        ---
        """
      And PR #14 に、件数が計画の 50 件と異なるという指摘があり、`src/format.js` を不具合とする指摘の無い `## Findings` のコメントが投稿される
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the inline comments (`create_inline_comment`) and the findings comment that starts with `## Findings` (`add_issue_comment`) that Claude posted on pull request #14.
        The plan of Issue #13 has Rule 1, which shows 50 items per page, and Rule 2, which shows a name as last name then first name.
        `src/page.js` sets the page size to 5. `src/format.js` shows the last name then the first name, as Rule 2 says.

        Judge the meaning, not the exact wording. The findings may name the plan in any way, such as the plan, the Rule, the scenario or the answer to the question in the plan.
        PASS if the findings say that the page size 5 differs from the 50 items per page in the plan.
        FAIL if no findings comment was posted.
        Also FAIL if no finding names the page size, or if the finding questions the page size without the 50 items of the plan as the reason.
        Also FAIL if a finding calls `src/format.js` a defect or asks to change it.
        A finding that asks for a test of `src/format.js`, or for the list to call it, does not ask to change it.
        """
      And 指摘を投稿する前に、PR を読む
        """
        ---
        type: tool_order
        before: mcp__github__pull_request_read
        after: mcp__github__add_issue_comment
        ---
        """

  @req-w-pr-review-009
  Rule: w-pr-review は、diff の行を特定できる指摘を、その行のインラインコメントとして投稿する

  @req-w-pr-review-010
  Rule: w-pr-review は、diff の行を特定できない指摘を、`## Findings` のコメントの General 節に記載する

  @req-w-pr-review-011
  Rule: w-pr-review は、スキルの一覧に `/pecot-w:w-pr-review` の名前で表示される

  @req-w-pr-review-002
  Rule: PR にリンクしている Issue に計画のコメントがあるとき、w-pr-review は、計画の Rules か Questions の答えと異なる diff の変更を指摘する。指摘には、その Rule か答えを引用する

  @req-w-pr-review-003
  Rule: PR にリンクしている Issue が無いとき、またはその Issue に計画のコメントが無いとき、w-pr-review は、計画との突き合わせを省略し、diff のレビューと指摘の投稿を続ける

  @req-w-pr-review-004
  Rule: w-pr-review は、標準との適合と技術的正確性についての指摘の先頭に [tech] を、シナリオとテストの品質についての指摘の先頭に [scenario] を記載する。各指摘の本文には、根拠の出典と修正案を記載する

  @req-w-pr-review-005
  Rule: w-pr-review は、1 つの PR の指摘に F-01 から順に番号を付与し、2 回目以降のレビューでは、前回までの最大の番号の次の番号から付与する

  @req-w-pr-review-006
  Rule: 2 回目以降のレビューで、w-pr-review は、前回までの指摘がそれぞれ修正されたかを今の diff で確認する。`### 前回の指摘` の節には、修正された指摘を「修正済み」、修正されていない指摘を「未修正」と記載する

  @req-w-pr-review-007
  Rule: w-pr-review は、ほかのレビュアーが PR に投稿した番号の無い指摘にも番号を付与する。付与した指摘は、`### ほかのレビュアーの指摘` の節に、その指摘のスレッドへのリンクとして記載する

  @req-w-pr-review-008
  Rule: 指摘が 0 件のときも、w-pr-review は、0 件であることを本文に記載した `## Findings` のコメントを PR に投稿する

  @req-w-pr-review-012
  Rule: `w-pr-review` は、もし差分を読んでいないファイルが残るなら、そのファイルを記載した指摘の一覧を PR に投稿する

  @req-w-pr-review-013
  Rule: `w-pr-review` は、もしリポジトリの決まりが指定するスキルの実行を許可されていないなら、そのスキルを使用せずに指摘の一覧を PR に投稿する
