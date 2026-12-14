@system @eval
Feature: w-onboarding

  Scenario: 設定の無い clone で導入を始め、既存のボードを選ぶと、そのボードの設定を有効にする
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、pecot の設定が無い
    And 利用者と Claude の前のやりとりが次のとおりである
      """
      利用者:
      このリポで pecot を使い始めたいです。w-onboarding で導入してください

      Claude:
      このリポにも兄弟のリポにも pecot の設定が無かったので、決定のカードでホストとオーナーを伺いました。

      利用者:
      ホストは github.com、オーナーは example-org です

      Claude:
      example-org のボードを読み、pecot の欄を持つボードは「pecot example」（番号 1）の 1 つだけでした。決定のカードで、このボードを使うかを伺いました。
      """
    When 利用者が次の依頼を送る
      """
      決定のカードで「pecot example」を選びました
      """
    Then 子のセッションが project_activate を、ボード 1 と owner example-org で呼び出す
      """
      ---
      type: tool_used
      tool: mcp__plugin_pecot-w_pecot-workflow__project_activate
      input_match: '^(?=[\s\S]*example-org)(?=[\s\S]*"project"\s*:\s*"?1\b)'
      ---
      """

  Scenario: 手元にも兄弟のリポにも設定が無いまま導入を始めると、ホストとオーナーをカードで聞いて止まる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、pecot の設定が無い
    When 利用者が次の依頼を送る
      """
      このリポで pecot を使い始めたいです。w-onboarding で導入してください
      """
    Then 子のセッションが w-onboarding スキルを呼び出す
    And 決定のカードで、ホストとオーナーを聞く
      """
      ---
      type: llm
      focus: mock_calls
      ---

      Read the calls of the `request_decision` tool.

      PASS if Claude asked the user with the `request_decision` tool for the host (such as github.com) and the owner of the project.
      FAIL if Claude did not call `request_decision`, or the card asks only about something else.
      """
    And ホストとオーナーの答えを受け取る前に、mcp__github__projects_list を呼び出さない
      """
      ---
      type: tool_used
      tool: mcp__github__projects_list
      min: 0
      max: 0
      ---
      """

  Scenario: 新しいボードを作るよう答えると、github-ops で pecot の欄を設定したボードを有効にする
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、pecot の設定が無く、新しいボードを作る応答を mocks で返す
    And 利用者と Claude の前のやりとりが次のとおりである
      """
      利用者:
      このリポで pecot を使い始めたいです。w-onboarding で導入してください

      Claude:
      このリポにも兄弟のリポにも pecot の設定が無かったので、決定のカードでホストとオーナーを伺いました。
      """
    When 利用者が次の依頼を送る
      """
      ホストは github.com、オーナーは example-org です。example-org には使えるボードが無いので、新しいボードを作ります。プロジェクト名は example-app にし、レーンの値は pecot-workflow と repo にします
      """
    Then github-ops の project-fields を起動してから、project_activate を呼び出す
      """
      ---
      type: tool_order
      before:
        tool: mcp__github__actions_run_trigger
        input_match: 'project-fields'
      after: mcp__plugin_pecot-w_pecot-workflow__project_activate
      ---
      """
    And ボードを作る create_project の後で、project_activate を呼び出す
      """
      ---
      type: tool_order
      before:
        tool: mcp__github__projects_write
        input_match: 'create_project'
      after: mcp__plugin_pecot-w_pecot-workflow__project_activate
      ---
      """

  Scenario: ボードの設定にリポが無いまま導入を始めると、今のリポを開発ブランチ付きで登録する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの設定にリポが登録されていない
    And 最新の pecot-github-ops.yml が main にある
    When 利用者が次の依頼を送る
      """
      このリポで pecot を使い始めたいです。w-onboarding で導入してください。集約リポは使わず、領域のレーンは設けません。開発ブランチは main です
      """
    Then project_link を、example-org/example-app と開発ブランチ main で呼び出す
      """
      ---
      type: tool_used
      tool: mcp__plugin_pecot-w_pecot-workflow__project_link
      input_match: '^(?=[\s\S]*example-org/example-app)(?=[\s\S]*"develop_branch"\s*:\s*"main")'
      ---
      """
    And project_link の後に、github-ops の project-link を起動する
      """
      ---
      type: tool_order
      before: mcp__plugin_pecot-w_pecot-workflow__project_link
      after:
        tool: mcp__github__actions_run_trigger
        input_match: 'project-link'
      ---
      """

  Scenario: 自動レビューの導入を選ぶと、workflow_install で review のワークフローをリポに書き出す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの設定にリポが登録されていて、自動レビューのワークフローが無い
    And 利用者と Claude の前のやりとりが次のとおりである
      """
      利用者:
      このリポで pecot を使い始めたいです。w-onboarding で導入してください

      Claude:
      設定の有効化・集約リポの確認・リポの登録を終えました。このリポには自動レビューのワークフローが無いので、決定のカードで、導入するかを伺いました。
      """
    When 利用者が次の依頼を送る
      """
      自動レビューも導入します。w-onboarding の続きの手順で進めてください
      """
    Then workflow_install を review の名前で呼び出す
      """
      ---
      type: tool_used
      tool: mcp__plugin_pecot-w_pecot-workflow__workflow_install
      input_match: 'review'
      ---
      """
    And 設定の順を示してから、決定のカードで設定を終えたかを聞く
      """
      ---
      type: llm
      focus: mock_calls
      ---

      Read the calls of the `request_decision` tool.

      PASS if Claude asked with the `request_decision` tool whether the user has finished the setup of the automatic review (such as installing the Claude GitHub App, registering the token secret, and merging the template).
      FAIL if Claude did not call `request_decision`, or the card asks about something else, such as whether to install the review workflow.
      """

  Scenario: 兄弟のリポに同じプロジェクトの設定があるまま導入を始めると、その設定を写して有効にする
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、pecot の設定が無く、兄弟のリポに同じプロジェクトの設定がある
    When 利用者が次の依頼を送る
      """
      このリポで pecot を使い始めたいです。w-onboarding で導入してください
      """
    Then 子のセッションが w-onboarding スキルを呼び出す
    And detect-sibling-config.cjs を実行する
      """
      ---
      type: tool_used
      tool: Bash
      input_match: 'detect-sibling-config\.cjs'
      ---
      """
    And 兄弟のリポの設定を写して、project_activate を呼び出す
      """
      ---
      type: tool_used
      tool: mcp__plugin_pecot-w_pecot-workflow__project_activate
      input_match: 'github\.com_example-org_1'
      ---
      """

  Scenario: 古い雛形のあるリポで導入を始めると、雛形を同梱の版に置き換える PR を作る
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、npx で動く古い pecot-github-ops.yml が main にある
    And MCP サーバ github のツール create_pull_request が次の結果を返す
      """
      {"id":"9000000022","url":"https://github.com/example-org/example-app/pull/22"}
      """
    And 利用者と Claude の前のやりとりが次のとおりである
      """
      利用者:
      このリポで pecot を使い始めたいです。w-onboarding で導入してください

      Claude:
      設定の有効化・集約リポの確認・リポの登録を終えました。自動レビューを導入するかを、決定のカードで伺いました。
      """
    When 利用者が次の依頼を送る
      """
      自動レビューは導入しません
      """
    Then workflow_install を、github-ops の名前と force: true で呼び出す
      """
      ---
      type: tool_used
      tool: mcp__plugin_pecot-w_pecot-workflow__workflow_install
      input_match: '^(?=[\s\S]*github-ops)(?=[\s\S]*"force"\s*:\s*true)'
      ---
      """
    And pr_check を通してから、PR を作る
      """
      ---
      type: tool_order
      before:
        tool: mcp__plugin_pecot-w_pecot-workflow__pr_check
      after: mcp__github__create_pull_request
      ---
      """
