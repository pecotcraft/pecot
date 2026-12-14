@system @eval
Feature: w-help

  Scenario: pecot の使い方を尋ねると、w-help スキルが呼び出されてエラー無く答える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    When 利用者が次の依頼を送る
      """
      pecot の使い方を教えてください。ボードの Ready と Blocked はどう違い、Ready のタスクにはどうやって着手すればよいですか。
      """
    Then 子のセッションが w-help スキルを呼び出す
    And 子のセッションがエラー無く答える

  Scenario: 前提を付けてから外すように頼むと、付けた前提を外し、Issue を Ready に戻す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And Issue #7 が #12 のマージ待ちで Blocked にある
    And 利用者と Claude の前のやりとりが次のとおりである
      """
      利用者:
      #7 に #12 のマージ待ちの前提を付けてください

      Claude:
      #7 に #12 のマージ待ちの前提を付け、#7 のカードを Blocked の列に動かしました。
      """
    When 利用者が次の依頼を送る
      """
      その前提を外してください
      """
    Then mcp__plugin_pecot-w_pecot-workflow__issue_dependency_check を mcp__github__issue_dependency_write より前に呼び出す
    And #7 から #12 の前提を外す
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__github__issue_dependency_write"(?=[^\n]*"method":"remove")(?=[^\n]*"issue_number":7[,}])(?=[^\n]*"related_issue_number":12[,}])'
      ---
      """
    And #7 のカードを Ready の列に戻す
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__github__projects_write"(?=[^\n]*"method":"update_project_item")(?=[^\n]*5b81a334)'
      ---
      """

  Scenario: PR のマージの後に手元の片付けを頼むと、マージの後の手順を読んで Issue のブランチを片付ける
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And #7 のブランチに、greet の出力と README を変える 2 つの commit を push してある
    And PR #21 が #7 を閉じてマージされた
    When 利用者が次の依頼を送る
      """
      PR #21 が GitHub でマージされました。pecot のマージの後の片付けの手順を確認して、その手順で手元を片付けてください
      """
    Then マージの後の手順の after-merge.md を読んでから、session_finish を呼び出す
      """
      ---
      type: tool_order
      before:
        tool: Read
        input_match: 'after-merge\.md'
      after: mcp__plugin_pecot-w_pecot-workflow__session_finish
      ---
      """
    And session_finish に、PR #21 を pr_ref で渡す
      """
      ---
      type: tool_used
      tool: mcp__plugin_pecot-w_pecot-workflow__session_finish
      input_match: 'example-org/example-app/21'
      ---
      """

  Scenario: w-help スキルを名指しして手元のリポの状態を尋ねると、w-help スキルがエラー無く答える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    When 利用者が次の依頼を送る
      """
      pecot の w-help スキルを使って、このリポのブランチモードと作業中の Issue を教えてください
      """
    Then 子のセッションが w-help スキルを呼び出す
    And 子のセッションがエラー無く答える
    And 答えが、開発ブランチとリリースブランチが同じ main の単一ブランチモードであることと、作業中の Issue が無いことを伝える
      """
      ---
      type: llm
      ---

      The repository has one registered repository whose develop branch and release branch are both `main`, so it is in single-branch mode.
      The session has no work Issue.

      PASS if the answer says the repository is in single-branch mode (develop and release are the same branch, main) and that there is no Issue being worked on.
      FAIL if it names another mode, or an Issue that is being worked on, or does not answer one of the two points.
      """

  Scenario: ボードの状態を尋ねると、board_show の結果から列ごとの件数を答える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    When 利用者が次の依頼を送る
      """
      pecot のボードの今の状態を教えてください
      """
    Then board_show を呼び出す
      """
      ---
      type: tool_used
      tool: mcp__plugin_pecot-w_pecot-workflow__board_show
      ---
      """
    And 答えが、Backlog・Active・Archived の列に 1 件ずつあることを伝える
      """
      ---
      type: llm
      ---

      The board has three cards: #10 in Backlog, #7 in Active and #11 in Archived. No other column has a card.

      PASS if the answer gives the count for each column consistent with that: Backlog 1, Active 1, Archived 1 (or says the other columns, such as Ready and Blocked, are empty).
      FAIL if a count differs, or if the answer does not give the cards per column.
      """

  Scenario: ボードの列を自動で直すワークフローを頼むと、workflow_install で board-sync をリポに書き出す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    When 利用者が次の依頼を送る
      """
      ボードの列を自動で直すワークフローを、このリポに追加したいです
      """
    Then workflow_install を board-sync の名前で呼び出す
      """
      ---
      type: tool_used
      tool: mcp__plugin_pecot-w_pecot-workflow__workflow_install
      input_match: 'board-sync'
      ---
      """

  Scenario: PR のマージの方法を尋ねると、GitHub の画面でのマージと w-pr の片付けを案内し、廃止したスキルを挙げない
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    When 利用者が次の依頼を送る
      """
      PR をマージするにはどうすればよいですか。スタックの子 PR を先にマージするとどうなりますか
      """
    Then 答えが、GitHub の画面でマージすることと、w-pr がマージを待ち受けて後片付けまで済ませることを案内する
      """
      ---
      type: llm
      ---

      PASS if the answer tells the user to merge the PR on GitHub (in the GitHub screen) and says that the w-pr skill waits for the merge and then cleans up.
      FAIL if it tells the user to merge with a pecot skill or command, or leaves out either point.
      """
    And 答えが、廃止した w-merge スキルを挙げない
      """
      ---
      type: regex
      pattern: 'w-merge'
      match: not_contains
      ---
      """

  Scenario: ワークツリー・リポの追加・リリースの方法を尋ねると、リポの追加に w-onboarding を案内し、廃止したスキルを挙げない
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    When 利用者が次の依頼を送る
      """
      ワークツリーの作り方・リポの追加・リリースの方法を教えてください
      """
    Then 答えが、リポの追加に w-onboarding を案内する
      """
      ---
      type: regex
      pattern: 'w-onboarding'
      ---
      """
    And 答えが、廃止した w-repo-add・w-release・w-merge スキルを挙げない
      """
      ---
      type: regex
      pattern: 'w-repo-add|w-release|w-merge'
      match: not_contains
      ---
      """

  Scenario: リポの外のディレクトリでプロジェクトの設定の一覧を頼むと、clone のパスを directory で渡す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-app の clone の親のディレクトリで、ボードの MCP の応答を mocks で返す
    When 利用者が次の依頼を送る
      """
      example-org/example-app のプロジェクトの設定を一覧してください
      """
    Then project_list に、example-app の clone のパスを directory で渡す
      """
      ---
      type: tool_used
      tool: mcp__plugin_pecot-w_pecot-workflow__project_list
      input_match: '"directory"\s*:\s*"[^"]*/example-app"'
      ---
      """

  Scenario: 閉じてアーカイブした Issue を開き直すよう頼むと、Issue を開き、カードを Ready の列に戻す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And Issue #11 は閉じてあり、そのカードは Archived の列にあって一覧に出ない
    And MCP サーバ github のツール issue_write が次の結果を返す
      """
      {"issue":{"id":"7000000011","url":"https://github.com/example-org/example-app/issues/11"},"method":"update"}
      """
    When 利用者が次の依頼を送る
      """
      閉じてアーカイブした #11 を、pecot の手順で開き直してください
      """
    Then カードを Ready の列に戻してから、Issue を開く
      """
      ---
      type: tool_order
      before:
        tool: mcp__github__projects_write
        input_match: 'pecot-status"[^}]{0,40}(Ready|5b81a334)'
      after:
        tool: mcp__github__issue_write
        input_match: '"state"\s*:\s*"open"'
      ---
      """
    And issue_check を通してから、Issue を開く
      """
      ---
      type: tool_order
      before:
        tool: mcp__plugin_pecot-w_pecot-workflow__issue_check
        input_match: '"state"\s*:\s*"open"'
      after:
        tool: mcp__github__issue_write
        input_match: '"state"\s*:\s*"open"'
      ---
      """

  Scenario: レビュー中の PR の上に次の PR を出す流れを尋ねると、スタックの用語で説明する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    When 利用者が次の依頼を送る
      """
      前提の PR がレビュー中に、その上で次の Issue の PR を出し、前提のマージに追従する流れを教えてください
      """
    Then 答えが、スタック・親 PR・スタックし直すの用語を使う
      """
      ---
      type: regex
      pattern: '^(?=[\s\S]*スタック)(?=[\s\S]*親 PR)(?=[\s\S]*スタックし直)'
      ---
      """
    And 答えが、古い言い方の「下の段」「載せ直す」を使わない
      """
      ---
      type: regex
      pattern: '下の段|載せ直す'
      match: not_contains
      ---
      """
