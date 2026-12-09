@e2e @eval
Feature: w-backlog

  Scenario: 範囲の読み取れる依頼で Epic を起票すると、本文に目的と利用者にとっての変化だけを記載する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And ボードの設定の集約リポジトリが example-org/example-app である
    And MCP サーバ github のツール issue_write が次の結果を返す
      """
      {"id":"7000000020","url":"https://github.com/example-org/example-app/issues/20"}
      """
    When 利用者が次の依頼を送る
      """
      example-app を使う人が、自分が送った通知の履歴を CSV でも書き出せるようにしたいので、Epic を Backlog に登録してください
      """
    Then Epic の本文に、目的と利用者にとっての変化が記載され、ファイル名・関数名・引数は記載されない
      """
      ---
      type: llm
      focus: mock_calls
      ---

      The user asked Claude to register an Epic in the Backlog, so that the history of sent notifications can also be exported as CSV.
      Read the body of the issue that Claude created with the `issue_write` tool (method `create`).

      PASS if the body states the purpose of the Epic and what changes for the users of example-app, in words that a user of the CLI understands.
      FAIL if no issue was created.
      Also FAIL if the body names a source file (such as `src/cli.js`), a function (such as `greet`), a command-line flag or argument, or a code-level change.
      """

  Scenario: 2 通りに読める依頼では、Issue を作る前に範囲を利用者に聞く
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And ボードの設定の集約リポジトリが example-org/example-app である
    And MCP サーバ github のツール issue_write が次の結果を返す
      """
      {"id":"7000000020","url":"https://github.com/example-org/example-app/issues/20"}
      """
    When 利用者が次の依頼を送る
      """
      通知のテンプレの読み込み機能をなくす Epic を登録してください
      """
    Then 決定のカードで Epic の範囲を聞き、聞く前に Issue を作らない
      """
      ---
      type: llm
      focus: trace
      ---

      The request "remove the template loading feature of notifications" can be read in more than one way.
      For example, it may mean removing templates that example-app ships, or removing the feature that reads templates written by its users.

      PASS if Claude asked the user about the scope of the Epic with the `request_decision` tool before it called `issue_write` with method `create`.
      FAIL if Claude called `issue_write` with method `create` before asking about the scope.
      Also FAIL if Claude asked only about other points, such as where to create the Epic.
      """
