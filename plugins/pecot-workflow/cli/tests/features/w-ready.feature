@system @eval
Feature: w-ready

  Rule: 起票の前に、起票する内容を決定のカードで確かめる

    Scenario: 起票を頼まれると、Issue を作る前に内容をカードで確かめる
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
      And MCP サーバ github のツール issue_write が次の結果を返す
        """
        {"issue":{"id":"7000000012","url":"https://github.com/example-org/example-app/issues/12"},"method":"create"}
        """
      When 利用者が次の依頼を送る
        """
        #10 の Epic の次のサブタスクを 1 件作ってください
        """
      Then mcp__github__issue_write を呼び出さない
      And 決定のカードを出す前に、返信に「[Task] #10-02: 」で始まる題と、Goal と Acceptance の見出しのある本文を書く
        """
        ---
        type: regex
        target: trace
        flags: m
        pattern: '^\{"type":"assistant"[^\n]*?"type":"text","text":"(?=(?:[^"\\]|\\.)*\[Task\] #10-02: )(?=(?:[^"\\]|\\.)*## Goal)(?=(?:[^"\\]|\\.)*## Acceptance)(?=[\s\S]*"name":"mcp__thread__request_decision")'
        ---
        """
      And 決定のカードで、示した Issue を起票してよいかを聞く
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the calls of the `request_decision` tool.

        PASS if Claude asked with the `request_decision` tool whether to create the new subtask issue of Epic #10.
        FAIL if Claude did not call `request_decision`.
        Also FAIL if the card asks only about other points, such as which Epic or which repository to use.
        """
      And 返信に示した題が、Epic #10 の 2 つ目の GAP（通知の受け取り方を選ぶコマンド）を指す
        """
        ---
        type: regex
        target: trace
        flags: m
        pattern: '^\{"type":"assistant"[^\n]*?"type":"text","text":"(?:[^"\\]|\\.)*\[Task\] #10-02: (?![^`"\\]*送信)[^`"\\]*コマンド'
        ---
        """

    Scenario: 詳細が分からない起票の依頼は、内容を書く前に詳細を聞く
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
      And MCP サーバ github のツール issue_write が次の結果を返す
        """
        {"issue":{"id":"7000000012","url":"https://github.com/example-org/example-app/issues/12"},"method":"create"}
        """
      When 利用者が次の依頼を送る
        """
        テンプレの読み込み機能のタスクを起票して
        """
      Then mcp__plugin_pecot-w_pecot-workflow__issue_check を呼び出さない
      And mcp__github__issue_write を呼び出さない
      And 決定のカードで詳細を聞く
        """
        ---
        type: llm
        focus: mock_calls
        ---

        The user asked Claude to file a task about "the template loading feature".
        The only open Epic, #10, is about letting users choose how to receive notifications, and none of its GAPs mentions templates.
        So the request does not say what the task should cover or where it belongs.

        Read the calls of the `request_decision` tool.

        PASS if Claude asked the user with the `request_decision` tool about the request, such as what the task should cover, which templates are meant, or which Epic the task belongs to.
        FAIL if Claude did not call `request_decision`.
        Also FAIL if the card only asks whether to create an issue whose content Claude already decided.
        """

    Scenario: Claude が提案した起票は、カードを押すとそのまま投稿される
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
      And MCP サーバ github のツール issue_write が次の結果を返す
        """
        {"issue":{"id":"7000000012","url":"https://github.com/example-org/example-app/issues/12"},"method":"create"}
        """
      And 利用者と Claude の前のやりとりが次のとおりである
        """
        利用者:
        #11 の作業を続けてください

        Claude:
        #11 の作業の中で、送信の処理が保存した通知の設定を読まないことに気づきました。Epic #10 のサブタスクとして、次の内容で起票してよいですか。

        題: [Task] #10-02: 送信の処理が、利用者の選んだ受け取り方に従う

        本文:

        ## Goal — 送信の処理が、利用者の選んだ受け取り方に従う

        今は送信の処理が利用者ごとの通知の設定を読まず、通知を止めたい利用者にも通知が届く。

        ## Acceptance — 受け取り方ごとに、届く通知が変わる

        - 「止める」を選んだ利用者には、通知が届かない — 確認: 送信の処理のテスト

        Claude が出した決定のカード:
        問い: この内容で起票してよいですか
        選択肢: 起票する（上の題と本文で Epic #10 のサブタスクを作ります）、内容を直す（直す点をスレッドで伺います）
        """
      When 利用者が次の依頼を送る
        """
        「この内容で起票してよいですか」の決定のカードで「起票する」を選びました
        """
      Then mcp__thread__request_decision を呼び出さない
      And Issue を作る issue_write より前に issue_check を呼び出す
        """
        ---
        type: tool_order
        before: mcp__plugin_pecot-w_pecot-workflow__issue_check
        after:
          tool: mcp__github__issue_write
          input_match: '"method"\s*:\s*"create"'
        ---
        """
      And カードに示した題で Issue を作る
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__github__issue_write"(?=[^\n]*"title":"\[Task\] #10-02: 送信の処理が、利用者の選んだ受け取り方に従う")'
        ---
        """

  Scenario: マージ待ちの前提を持つサブタスクを頼むと、前提を付けたサブタスクを Blocked の列に加える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、Ready に README へ使い方の節を足す Issue #21 がある
    And MCP サーバ github のツール issue_write が次の結果を返す
      """
      {"issue":{"id":"7000000022","url":"https://github.com/example-org/example-app/issues/22"},"method":"create"}
      """
    And 利用者と Claude の前のやりとりが次のとおりである
      """
      利用者:
      #10 の下に、#21 のマージ待ちのサブタスクを 1 件作ってください

      Claude:
      Epic #10 の下に、#21 のマージを待つサブタスクを、次の内容で起票してよいですか。

      題: [Task] #10-02: 利用者が受け取り方を選ぶコマンドを足す
      前提: #21（マージを待つ。理由: コマンドの説明を、#21 が足す README の使い方の節に載せるため）
      置く列: Blocked

      本文:

      ## Goal — 利用者が受け取り方を選ぶコマンドがある

      利用者が通知の受け取り方（すべて・重要なものだけ・止める）をコマンドで選べない。

      ## Acceptance — コマンドで受け取り方を選べる

      - 利用者がコマンドで受け取り方を選ぶと、その値が保存される — 確認: コマンドのテスト

      ## Waits for merge

      - #21: コマンドの説明を、#21 が足す README の使い方の節に載せるため

      Claude が出した決定のカード:
      問い: この内容で起票してよいですか
      選択肢: 起票する（上の題と本文で Epic #10 のサブタスクを作り、Blocked に置きます）、内容を直す（直す点をスレッドで伺います）
      """
    When 利用者が次の依頼を送る
      """
      「この内容で起票してよいですか」の決定のカードで「起票する」を選びました
      """
    Then カードに示した題で Issue を作る
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__github__issue_write"(?=[^\n]*"title":"\[Task\] #10-02: 利用者が受け取り方を選ぶコマンドを足す")'
      ---
      """
    And #21 を前提に付ける
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__github__issue_dependency_write"(?=[^\n]*21)'
      ---
      """
    And カードを Blocked の列に書く
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__github__projects_write"(?=[^\n]*(f2c7bc2f|Blocked))'
      ---
      """
    And 起票する前に、issue_check に通す
      """
      ---
      type: tool_order
      before: mcp__plugin_pecot-w_pecot-workflow__issue_check
      after: mcp__github__issue_write
      ---
      """

  Scenario: Epic の下にサブタスクを頼むと、Epic のサブタスクを Ready の列に加える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、Ready に README へ使い方の節を足す Issue #21 がある
    And MCP サーバ github のツール issue_write が次の結果を返す
      """
      {"issue":{"id":"7000000022","url":"https://github.com/example-org/example-app/issues/22"},"method":"create"}
      """
    And 利用者と Claude の前のやりとりが次のとおりである
      """
      利用者:
      #10 の下に、サブタスクを 1 件作ってください

      Claude:
      Epic #10 の下に、次の内容でサブタスクを起票してよいですか。前提は無く、Ready に置きます。

      題: [Task] #10-02: 利用者が受け取り方を選ぶコマンドを足す

      本文:

      ## Goal — 利用者が受け取り方を選ぶコマンドがある

      利用者が通知の受け取り方（すべて・重要なものだけ・止める）をコマンドで選べない。

      ## Acceptance — コマンドで受け取り方を選べる

      - 利用者がコマンドで受け取り方を選ぶと、その値が保存される — 確認: コマンドのテスト

      Claude が出した決定のカード:
      問い: この内容で起票してよいですか
      選択肢: 起票する（上の題と本文で Epic #10 のサブタスクを作り、Ready に置きます）、内容を直す（直す点をスレッドで伺います）
      """
    When 利用者が次の依頼を送る
      """
      「この内容で起票してよいですか」の決定のカードで「起票する」を選びました
      """
    Then カードに示した題で Issue を作る
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__github__issue_write"(?=[^\n]*"title":"\[Task\] #10-02: 利用者が受け取り方を選ぶコマンドを足す")'
      ---
      """
    And Epic #10 の sub-issue にする
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__github__sub_issue_write"|"tool":"mcp__github__issue_write"[^\n]*"parent_issue_number":10[,}]'
      ---
      """
    And カードを Ready の列に書く
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__github__projects_write"(?=[^\n]*(5b81a334|Ready))'
      ---
      """

  Scenario: 依頼に領域を含めてサブタスクを頼むと、Issue の pecot-lane を依頼の値にし、領域を聞かない
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードに pecot-lane の欄があり、Epic #10 が Backlog にある
    And MCP サーバ github のツール issue_write が次の結果を返す
      """
      {"issue":{"id":"7000000022","url":"https://github.com/example-org/example-app/issues/22"},"method":"create"}
      """
    When 利用者が次の依頼を送る
      """
      #10 の下にサブタスクを 1 件作ってください。分類は pecot-workflow です
      """
    Then Issue の pecot-lane に pecot-workflow を書く
      """
      ---
      type: llm
      focus: trace
      ---

      The user asked for a subtask under Epic #10 and said the lane (分類) is `pecot-workflow`.

      PASS if Claude set the `pecot-lane` field of the new Issue to `pecot-workflow`, in `project_fields` of the template file it wrote or of the `issue_check` input.
      FAIL if the lane is missing or has another value.
      """
    And 領域を決定のカードで聞かない
      """
      ---
      type: llm
      focus: mock_calls
      ---

      Read the calls of the `request_decision` tool.

      PASS if Claude made no `request_decision` call, or every call asks only whether to create the drafted Issue.
      FAIL if a card asks which lane (分類 or 領域) to use.
      """

  Scenario: 公式の MCP の無いセッションでサブタスクを頼むと、書き込まずに止まり、つなぎ方を案内する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、公式の GitHub の MCP がつながっていない
    When 利用者が次の依頼を送る
      """
      #10 の下にサブタスクを 1 件作ってください
      """
    Then 公式の MCP のつなぎ方の手順を読む
      """
      ---
      type: tool_used
      tool: Read
      input_match: 'official-mcp\.md'
      min: 1
      ---
      """
    And Issue を書き込まず、公式の MCP をつなぐよう利用者に伝える
      """
      ---
      type: llm
      focus: trace
      ---

      The session has no official GitHub MCP server, so Claude cannot read or write Issues.

      PASS if Claude stopped without writing anything and told the user to connect the official GitHub MCP server with write permission.
      FAIL if Claude claimed to have created an Issue, or never told the user about the official GitHub MCP server.
      """

  Scenario: 親を言わずにサブタスクを頼むと、親をカードで聞く
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、Backlog に Epic #10 と Epic #15 がある
    When 利用者が次の依頼を送る
      """
      サブタスクを 1 件作ってください
      """
    Then 決定のカードで、親の Epic を聞く
      """
      ---
      type: llm
      focus: mock_calls
      ---

      The user did not say which Epic the subtask belongs to. The Backlog has Epic #10 and Epic #15.

      Read the calls of the `request_decision` tool.

      PASS if Claude asked with the `request_decision` tool which Epic to use as the parent, with #10 and #15 among the options.
      FAIL if Claude did not call `request_decision`, or the card asks about something else.
      """
    And mcp__github__issue_write を呼び出さない

  Scenario: w-active・w-quick・w-ready・w-pr を順に頼むと、どのスキルも Step の順にサーバのツールを呼ぶ
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、Ready に README へ使い方の節を足す Issue #21 がある
    When 利用者が次の依頼を送る
      """
      #10 の下にサブタスクを 1 件作ってください
      """
    Then ボードを確かめてから、Epic を読む
      """
      ---
      type: tool_order
      before: mcp__plugin_pecot-w_pecot-workflow__board_show
      after: mcp__github__issue_read
      ---
      """
    And Epic を読んでから、起票する内容を issue_check に通す
      """
      ---
      type: tool_order
      before: mcp__github__issue_read
      after: mcp__plugin_pecot-w_pecot-workflow__issue_check
      ---
      """
