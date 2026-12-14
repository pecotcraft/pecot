Feature: 計画のコメントを BDD の形で書く
  承認者は、計画のルールとシナリオを読み、実装の前に振る舞いに合意したい

  Rule: 計画は Story・Rules・Questions の 3 つの h2 で書き、Rule と質問ごとに番号付きの h3 を立てる

    @component-integration
    Scenario: Rule・シナリオ・質問に見出しを立てた計画は、チェックを通る
      Given 3 つの h2 の下に、Rule 1 の Rule・シナリオ・Q1 の質問の見出しを立てた計画の本文がある
      When スレッドの Claude が、その本文で issue_comment_check を呼ぶ
        """
        {"method": "add", "owner": "o", "repo": "r", "issue_number": 1, "template": "pecot-template://comment/plan"}
        """
      Then 結果の isError が false で、structuredContent の problems が空になる

    @component-integration
    Scenario: 今の形の計画は、チェックで止まる
      Given ## Plan と ## PECOT-Workflow の下に h3 を並べた計画の本文がある
      When スレッドの Claude が、その本文で issue_comment_check を呼ぶ
        """
        {"method": "add", "owner": "o", "repo": "r", "issue_number": 1, "template": "pecot-template://comment/plan"}
        """
      Then structuredContent の problems に、code が missing-section で "## Story" を含む項目がある

  Rule: 計画の Rules は、Rule の h3 の下に、テストレベルを添えたシナリオの h4 と、Given・When・Then の箇条書きを書く

    Background:
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる

    @system @eval
    Scenario: 合意の後に w-active が書く計画
      Given Issue #13「greet で名前を省いたら Hello, world! と表示する」が Ready にある
      When 利用者が次の依頼を送る
        """
        #13 に着手してください。シナリオは次の案で合意済みです。

        Feature: greet
          Rule: 名前を省くと、既定の挨拶を表示する
            @component
            Scenario: 名前を省く
              Given greet に名前を渡さない
              When greet を実行する
              Then Hello, world! と表示する
        """
      Then add_issue_comment に渡した本文の ## Rules に、合意した Rule の「Rule 1.」の h3 と、その下のテストレベルを添えた「Scenario:」の h4 と、Given・When・Then の語の後ろに文が続く
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the `body` of the `add_issue_comment` calls.

        PASS if the `## Rules` section of a body has an h3 that starts with `Rule 1.` for the agreed rule, an h4 under it that starts with `Scenario:` and names the test level (コンポーネントテスト or the like), and lines where the words Given, When and Then are each followed by a sentence.
        FAIL if no `add_issue_comment` call was made, or the body lacks any of these.
        """
      And 本文の h2 は ## Story・## Rules・## Questions の 3 つだけになる
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the `body` of the `add_issue_comment` calls.

        PASS if the h2 headings of the plan body are exactly `## Story`, `## Rules` and `## Questions`, and no other h2 appears.
        FAIL if no `add_issue_comment` call was made, or the body has another h2 or lacks one of the three.
        """

  Rule: 直した形の計画のコメントを、計画として見分ける

    Background:
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる

    @system @eval
    Scenario: w-review が計画の Questions の答えと diff を照らす
      Given Issue #13 に、## Story と ## Rules を持ち、Questions で「設定のファイルは足さない」と答えた計画のコメントがある
      And PR #14 は #13 を閉じ、src/greet.js と src/config.js を変更する
      When 自動レビューのワークフローが次の依頼を送る
        """
        /pecot-w:w-review example-org/example-app/14
        """
      Then review-findings の指摘が src/config.js を挙げ、根拠に計画のコメントの Questions の答えを示す

    @system @eval
    Scenario: w-handoff が計画のコメントとマージの結果を比べる
      Given Issue #13 に、## Story と ## Rules を持ち、Questions で「列の順は設定ファイルで決める」と答えた計画のコメントがある
      And Issue #13 の本文には、列の順の記述が無い
      And PR #14 は #13 を閉じ、列の順をコードに書いた src/export.js を足してマージされた
      When 引き継ぎのワークフローが次の依頼を送る
        """
        /pecot-w:w-handoff example-org/example-app/14
        """
      Then Epic への merge-diff の Variance に、列の順の決め方が計画と違う点が載る
