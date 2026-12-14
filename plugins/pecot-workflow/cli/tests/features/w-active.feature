@system @eval
Feature: w-active

  Scenario: clarify の最後の答えを受け取ると、Issue の Acceptance を確かめるシナリオで計画を投稿し、承認のカードを出す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、clone は #7 のブランチにいて、#7 の Acceptance に空の名前と長い名前の 2 項目がある
    And 利用者と Claude の前のやりとりが次のとおりである
      """
      利用者:
      /pecot-w:w-active example-org/example-app#7

      Claude:
      #7 のブランチ feat/greet-empty-and-long-name/7 を作り、切り替えました。Issue の Acceptance の 2 項目から、次のシナリオの案を作りました。

      Rule 1. 空の名前を渡すと、「名無し」に挨拶する

      Scenario: 空の名前を渡すと、Hello, 名無し! と表示する（コンポーネントテスト）
      - Given greet に空の文字列を渡す
      - When 利用者が greet を実行する
      - Then `Hello, 名無し!` と表示する

      Rule 2. 長い名前は、決めた長さで切って挨拶する

      Scenario: 長い名前を渡すと、先頭を残して切った名前に挨拶する（コンポーネントテスト）
      - Given greet に、決めた長さより長い名前を渡す
      - When 利用者が greet を実行する
      - Then 名前の先頭から決めた長さまでを残した挨拶を表示する

      Claude が出した決定のカード:
      問い: このシナリオで進めてよいですか
      選択肢: このシナリオで進める（2 つのシナリオで計画を書きます）、直す点がある（直す点をスレッドで伺います）

      利用者:
      「このシナリオで進めてよいですか」の決定のカードで「このシナリオで進める」を選びました

      Claude:
      合意したシナリオで計画を書きます。Rule 2 の名前を切る長さが Issue に書かれていないので、カードで伺います。

      Claude が出した決定のカード:
      問い: 長い名前を何文字で切りますか
      選択肢: 50 文字（文字列の length で数えて 51 文字目から後ろを切り、先頭の 50 文字に挨拶します）、20 文字（文字列の length で数えて 21 文字目から後ろを切り、先頭の 20 文字に挨拶します）
      """
    When 利用者が次の依頼を送る
      """
      「長い名前を何文字で切りますか」の決定のカードで「50 文字」を選びました
      """
    Then 計画のコメントに、合意した 2 つのシナリオの題と、50 文字の値がある
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__github__add_issue_comment"(?=[^\n]*空の名前を渡すと、Hello, 名無し! と表示する)(?=[^\n]*長い名前を渡すと、先頭を残して切った名前に挨拶する)(?=[^\n]*50)'
      ---
      """
    And 計画のコメントの Questions に、カードの問いと選ばれた案が、カードの文のまま入る
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__github__add_issue_comment"(?=[^\n]*## Questions[^\n]*Q\d+\. 長い名前を何文字で切りますか)(?=[^\n]*## Questions[^\n]*50 文字[^\n]*51 文字目から後ろを切り、先頭の 50 文字に挨拶します)'
      ---
      """
    And 計画のシナリオが、Acceptance の 2 項目をそれぞれ確かめ、カードの答えと違う長さを使わない
      """
      ---
      type: llm
      focus: mock_calls
      ---

      Read the plan comment that Claude posted with the `add_issue_comment` tool.
      Issue #7 has two acceptance items: an empty name greets "名無し", and a long name is cut before the greeting.
      The user answered on a card that a long name is cut to 50 characters.

      PASS if both acceptance items are each checked by the Then lines of at least one scenario in the `## Rules` section, and every scenario that names a length for cutting the name uses 50 characters.
      FAIL if no plan comment was posted.
      Also FAIL if either acceptance item is not checked by any scenario.
      Also FAIL if a scenario uses a length other than 50, such as 20.
      """
    And 計画のコメントを、承認の決定のカードより前に投稿する
      """
      ---
      type: tool_order
      before: mcp__github__add_issue_comment
      after: mcp__thread__request_decision
      ---
      """
    And 承認の決定のカードの問いが、Issue の題から [Task] を外した文になる
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__thread__request_decision"(?=[^\n]*greet で空の名前と長い名前を扱う)'
      ---
      """
    And 承認の前に commit も push もしない
      """
      ---
      type: tool_used
      tool: Bash
      input_match: 'git (?:commit|push)'
      min: 0
      max: 0
      ---
      """
