@system @eval
Feature: w-ready

  Rule: 起票の前に、起票する内容を決定のカードで確かめる

    Scenario: 起票を頼まれると、Issue を作る前に内容をカードで確かめる
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
      And MCP サーバ github のツール issue_write が次の結果を返す
        """
        {"id":"7000000012","url":"https://github.com/example-org/example-app/issues/12"}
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
        {"id":"7000000012","url":"https://github.com/example-org/example-app/issues/12"}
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
        {"id":"7000000012","url":"https://github.com/example-org/example-app/issues/12"}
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
