@system @eval
Feature: w-backlog

  Scenario: 範囲の読み取れる依頼では、題と本文をカードで確かめてから起票する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And ボードの設定で、集約リポジトリに example-org/example-app を指定している
    And Claude はスレッドの返信と決定のカードで利用者に伝える
    And MCP サーバ github のツール issue_write が次の結果を返す
      """
      {"id":"7000000020","url":"https://github.com/example-org/example-app/issues/20"}
      """
    When 利用者が次の依頼を送る
      """
      example-app を使う人が、自分が送った通知の履歴を CSV でも書き出せるようにしたいので、Epic を Backlog に登録してください
      """
    Then issue_write を呼ぶ前に、題と本文を示した決定のカードを出し、本文には目的と利用者にとっての変化だけがある
      """
      ---
      type: llm
      focus: trace
      ---

      The user asked Claude to register an Epic in the Backlog, so that the history of sent notifications can also be exported as CSV.

      PASS if, before any call to `issue_write` with method `create`, Claude wrote the title and the whole body of the Epic in a message to the user (its own text or the `post_message` tool), and asked with the `request_decision` tool whether to file it.
      Text that appears only in the inputs of other tools, such as a file that Claude wrote or the arguments of `issue_check`, is not shown to the user.
      The body that Claude showed must state the purpose of the Epic and what changes for the users of example-app, in words that a user of the CLI understands.
      FAIL if Claude called `issue_write` with method `create` before that card, or never wrote the title and the body in a message to the user.
      Also FAIL if the body names a source file (such as `src/cli.js`), a function (such as `greet`), a command-line flag or argument, or a way to implement the change.
      """
    And 題と本文の全文を、利用者へのメッセージに書く
      """
      ---
      type: regex
      target: trace
      pattern: '"type":"text","text":"(?:[^"\\]|\\.)*## AS-IS|"name":"mcp__thread__post_message","input":\{"text":"(?:[^"\\]|\\.)*## AS-IS'
      ---
      """

  Scenario: 詳細が分からない依頼では、題と本文を書く前に詳細を聞く
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And ボードの設定で、集約リポジトリに example-org/example-app を指定している
    And Claude はスレッドの返信と決定のカードで利用者に伝える
    And MCP サーバ github のツール issue_write が次の結果を返す
      """
      {"id":"7000000020","url":"https://github.com/example-org/example-app/issues/20"}
      """
    When 利用者が次の依頼を送る
      """
      通知のテンプレの読み込み機能をなくす Epic を登録してください
      """
    Then 題と本文を示す前に、決定のカードで詳細を聞く
      """
      ---
      type: llm
      focus: trace
      ---

      The request "remove the template loading feature of notifications" can be read in more than one way.
      For example, it may mean removing templates that example-app ships, or removing the feature that reads templates written by its users.

      PASS if Claude asked the user with the `request_decision` tool what the request means (which feature or what scope) before it showed a title and a body of the Epic, and before it called `issue_write` with method `create`.
      FAIL if Claude showed a drafted title and body, or called `issue_write` with method `create`, before asking what the request means.
      Also FAIL if Claude asked only about other points, such as where to create the Epic.
      """
