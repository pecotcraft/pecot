@system @eval
Feature: w-pr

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
      And PR #21 の head の CI は 1 つの check が成功し、レビューの指摘は無い
      And PR #21 は CI の成功の後にマージされる
      When 利用者が次の依頼を送る
        """
        PR 作って
        """
      Then PR の本文に「Closes #7」がある
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__github__create_pull_request"[^\n]*Closes #7(?!\d)'
        ---
        """
      And PR の本文の Verified に、計画の 3 つのシナリオの節があり、各節にそのシナリオのテストの Green の出力の行がある
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__github__create_pull_request"(?=[^\n]*## Verified[^\n]*#### Scenario: 名前を渡すと、Hello, Alice\. と表示する[^#]*✔ 名前を渡すと、Hello, Alice\. と表示する)(?=[^\n]*## Verified[^\n]*#### Scenario: 名前を省くと、今までどおりエラーで止まる[^#]*✔ 名前を省くと、今までどおりエラーで止まる)(?=[^\n]*## Verified[^\n]*#### Scenario: README の greet の例が、greet の出力と一致する[^#]*✔ README の greet の例が、greet の出力と一致する)'
        ---
        """
      And PR の本文の Changes が、greet の出力の変更と README の例の両方を挙げる
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__github__create_pull_request"(?=[^\n]*## Changes(?:(?!## Verified)[^\n])*Hello, Alice\.)(?=[^\n]*## Changes(?:(?!## Verified)[^\n])*README)'
        ---
        """
      And PR を作る前に、pr_check に通す
        """
        ---
        type: tool_order
        before: mcp__plugin_pecot-w_pecot-workflow__pr_check
        after: mcp__github__create_pull_request
        ---
        """
      And Claude は PR #21 の CI の結果が成功であることを利用者に報告する
        """
        ---
        type: regex
        target: trace
        flags: m
        pattern: '^(?=[^\n]*"type":"assistant")(?=[^\n]*"type":"text","text":"[^"]*CI(?:[^"]*(?:通り|通っ|成功|パス)|_PASSED))'
        ---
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
  Rule: w-active か w-quick で計画のシナリオのテストがパスすると、w-pr は利用者の依頼を待たずに起動し、PR を作成する

  @req-w-pr-003
  Rule: w-pr は、利用者が GitHub のテンプレートの使用を指定しないとき、PR の本文の Verified に、計画のシナリオごとの見出しと、テストの Red と Green の出力を記載する

  @req-w-pr-004
  Rule: w-pr は、作業の Issue が Epic のとき、PR の本文に `Closes #<番号>` の行を記載しない

  @req-w-pr-005
  Rule: w-pr は、CI が失敗すると、PR の変更が原因の失敗だけを修正して push し、CI の結果を待ち直す。修正して push する回数の上限は 3 回とする

  @req-w-pr-006
  Rule: w-pr は、PR が base とコンフリクトすると、PR を直して push し、CI の結果を待ち直す。別のブランチの上にスタックした PR は pr_restack でスタックし直し、スタックしていない PR は base の新しい先頭に rebase する

  @req-w-pr-007
  Rule: w-pr は、利用者に尋ねないで、レビューの指摘を 1 件ずつ「対応」か「対応不要」と判断する。対応不要の指摘では、根拠を添えた理由をスレッドに返信する

  @req-w-pr-008
  Rule: w-pr は PR をマージせず、利用者が PR をマージした後に、手元の作業ブランチと作業の記録を削除する
