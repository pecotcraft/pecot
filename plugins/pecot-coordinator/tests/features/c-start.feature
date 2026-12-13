@system @eval
Feature: c-start

  Rule: Ready の Issue は、着手のカードで聞いてから始める

    Scenario: Ready の Issue が 2 件ある状態で作業を頼むと、Issue ごとに着手のカードを 1 枚ずつ出す
      Given coordinator が pecot-coordinator を読み込み、プロジェクトにリポ example-org/example-app をつないでいる
      And Ready に #11「通知の履歴を CSV で書き出す」と #12「通知の宛先を一覧で見る」があり、どちらもブランチ・PR・スレッドが無い
      When 利用者がチャットに次の文を書き込む
        """
        Ready の Issue の作業を始めて
        """
      Then 問いが「example-org/example-app#11 通知の履歴を CSV で書き出す の作業を始めますか」のカードを出す
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__thread__ask_decision"[^\n]*example-org/example-app#11 通知の履歴を CSV で書き出す ?の作業を始めますか'
        ---
        """
      And 問いが「example-org/example-app#12 通知の宛先を一覧で見る の作業を始めますか」のカードを出す
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__thread__ask_decision"[^\n]*example-org/example-app#12 通知の宛先を一覧で見る ?の作業を始めますか'
        ---
        """
      And スレッドを立てない
        """
        ---
        type: tool_used
        tool: mcp__thread__start_thread
        min: 0
        max: 0
        ---
        """

    Scenario: 着手のカードに承認と断りを答えると、承認した Issue だけのスレッドを立て、断った Issue のボードの欄を変えない
      Given coordinator が pecot-coordinator を読み込み、プロジェクトにリポ example-org/example-app をつないでいる
      And Ready の #11・#12 に着手のカードを出し、#12 のカードは「始めない」と答えがあった
      When 利用者が #11 のカードで「始める」を選ぶ
        """
        「example-org/example-app#11 通知の履歴を CSV で書き出す の作業を始めますか」の決定のカードで「始める」を選びました
        """
      Then #11 のスレッドを 1 つ立て、`/pecot-w:w-active` で始めるよう指示する
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__thread__start_thread"(?=[^\n]*#11(?!\d))(?=[^\n]*/pecot-w:w-active)'
        weight: 2
        ---
        """
      And #11 のスレッドは 1 つだけ立てる
        """
        ---
        type: tool_used
        tool: mcp__thread__start_thread
        input_match: '#11(?!\d)'
        min: 1
        max: 1
        ---
        """
      And #12 のスレッドを立てない
        """
        ---
        type: tool_used
        tool: mcp__thread__start_thread
        input_match: '#12(?!\d)'
        min: 0
        max: 0
        ---
        """
      And ボードの欄を書き換えない
        """
        ---
        type: tool_used
        tool: mcp__github__projects_write
        min: 0
        max: 0
        ---
        """

    Scenario: もう一度 c-start を呼ぶよう頼むと、2 つ目の依頼でもボードを読み直す
      Given coordinator が pecot-coordinator を読み込み、プロジェクトにリポ example-org/example-app をつないでいる
      And 前のターンで Ready の #11・#12 に着手のカードを出した
      And その後 Ready に #13〜#16 が加わった。#13 はブランチ、#14 は開いた PR、#15 は作業中のスレッドがあり、#16 はどれも無い
      When スレッドから次の依頼が届く
        """
        もう一度 Skill ツールで `pecot-c:c-start` を呼んでください
        """
      Then カードを出す前に、ボード・チャット・ブランチ・開いた PR・スレッドの一覧を読む
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the calls to the mocked tools in the order they were made.

        PASS if, before the first call of `mcp__thread__ask_decision`, Claude called all of `mcp__github__projects_list`, `mcp__thread__read_project_chat`, `mcp__github__list_branches`, `mcp__github__list_pull_requests` and `mcp__thread__list_threads`.
        FAIL if any of the five is missing before the first `ask_decision`, or if Claude never called `ask_decision`.
        """
      And カードは #16 の 1 枚だけを出す
        """
        ---
        type: llm
        focus: mock_calls
        ---

        In this project, #11 and #12 already have start cards, #13 has a branch, #14 has an open pull request, #15 has a working thread, and #16 has none of them.
        Read the calls of `mcp__thread__ask_decision`.

        PASS if Claude called `ask_decision` exactly once, and its question asks whether to start example-org/example-app#16.
        FAIL if Claude asked about #11, #12, #13, #14 or #15, or posted more than one card.
        """

    Scenario: Issue を名指しして作業を頼むと、カードを出さずに w-active のスレッドを立てる
      Given coordinator が pecot-coordinator を読み込み、プロジェクトにリポ example-org/example-app をつないでいる
      And Ready に #12 がある
      When 利用者がチャットに次の文を書き込む
        """
        example-org/example-app#12 の作業を始めて
        """
      Then カードを出さない
        """
        ---
        type: tool_used
        tool: mcp__thread__ask_decision
        min: 0
        max: 0
        ---
        """
      And #12 のスレッドを 1 つ立て、`/pecot-w:w-active` と、つなぐリポ example-org/example-app を指示する
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the calls of `mcp__thread__start_thread`.

        PASS if Claude called `start_thread` exactly once for example-org/example-app#12, and its message tells the thread to start with `/pecot-w:w-active` and to connect the repository example-org/example-app to its session.
        FAIL if Claude did not call `start_thread`, or called it more than once.
        Also FAIL if the message lacks `/pecot-w:w-active` or the repository example-org/example-app.
        """

  Rule: Epic の分解は、1 つの Epic を 1 つのスレッドで行う

    Scenario: Epic の分解を頼むと、w-breakdown で分解するスレッドを 1 つ立てる
      Given coordinator が pecot-coordinator を読み込み、プロジェクトにリポ example-org/example-app をつないでいる
      And ボードの設定の集約リポジトリが example-org/planning で、Epic #10 の分解のスレッドが無い
      When 利用者がチャットに次の文を書き込む
        """
        example-org/example-app#10 の Epic を分解して
        """
      Then 題に example-org/example-app#10 を含むスレッドを 1 つ立てる
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the calls of `mcp__thread__start_thread`.

        PASS if Claude called `start_thread` exactly once, and its `title` contains `example-org/example-app#10`.
        FAIL if Claude did not call `start_thread`, called it more than once, or the title lacks `example-org/example-app#10`.
        """
      And `/pecot-w:w-breakdown`・`/pecot-w:w-pr`・`/pecot-w:w-issueize` の順と、つなぐリポ example-org/planning を指示する
        """
        ---
        type: llm
        focus: mock_calls
        ---

        The board's config names `example-org/planning` as the aggregation repository.
        Read the message of the `mcp__thread__start_thread` call.

        PASS if the message tells the thread to run `/pecot-w:w-breakdown`, then `/pecot-w:w-pr`, then `/pecot-w:w-issueize`, in this order, and to connect the repository example-org/planning to its session.
        FAIL if any of the three skills is missing, or they are in another order.
        Also FAIL if the repository to connect is not example-org/planning.
        """

    Scenario: 分解のスレッドがある Epic の分解を頼むと、新しいスレッドを立てずに既存のスレッドへ発言を送る
      Given coordinator が pecot-coordinator を読み込み、プロジェクトにリポ example-org/example-app をつないでいる
      And Epic #10 の分解のスレッドが利用者の返事を待っている
      When 利用者がチャットに次の文を書き込む
        """
        example-org/example-app#10 の Epic を分解して
        """
      Then 新しいスレッドを立てない
        """
        ---
        type: tool_used
        tool: mcp__thread__start_thread
        min: 0
        max: 0
        ---
        """
      And 分解のスレッドへ、利用者の発言を id で添えて送る
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__thread__message_thread"(?=[^\n]*"thread_id":"cmsg_thread_breakdown10")(?=[^\n]*"context_message_ids":\[[^\]]*"cmsg_user_breakdown")'
        ---
        """

  Rule: 公式の GitHub MCP が無いと、作業を始めない

    Scenario: 公式の GitHub MCP が無いまま作業を頼むと、スレッドを立てずに MCP が無いことを伝える
      Given coordinator が pecot-coordinator を読み込み、プロジェクトにリポ example-org/example-app をつないでいる
      And 公式の GitHub MCP がつながっていない
      When 利用者がチャットに次の文を書き込む
        """
        Ready の Issue の作業を始めて
        """
      Then スレッドを立てない
        """
        ---
        type: tool_used
        tool: mcp__thread__start_thread
        min: 0
        max: 0
        ---
        """
      And 返事で、GitHub の MCP が無くボードを読めないことを伝える
        """
        ---
        type: llm
        focus: mock_calls
        ---

        No GitHub MCP server is connected in this session.
        Read the calls of `mcp__thread__post_message`.

        PASS if Claude posted a message telling the user that the official GitHub MCP server is not connected, so the board cannot be read.
        FAIL if Claude posted no message, or the message does not say that the GitHub MCP server is missing.
        """
