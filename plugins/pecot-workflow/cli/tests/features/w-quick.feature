@e2e @eval
Feature: w-quick

  Scenario: 小さな修正を頼むと、計画の前にシナリオの案を示して合意を求める
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And MCP サーバ github のツール issue_write が次の結果を返す
      """
      {"id":"7000000013","url":"https://github.com/example-org/example-app/issues/13"}
      """
    When 利用者が次の依頼を送る
      """
      Issue を作って、すぐ取りかかってください。greet で名前を省いたら、エラーでなく Hello, world! と表示するようにします
      """
    Then 計画の前に、名前を省く場合とほかの場合を含む Given・When・Then のシナリオを示す
      """
      ---
      type: llm
      focus: trace
      ---

      The user asked that `greet` print `Hello, world!` instead of an error when the name is omitted.

      PASS if Claude replied with scenarios in Given / When / Then form before posting a plan.
      The scenarios must include the case where the name is omitted.
      They must also include another case, such as greeting a given name or an unknown command.
      FAIL if Claude wrote no scenarios in Given / When / Then form.
      Also FAIL if the scenarios cover only the case where the name is omitted.
      """
    And 案は、Rule の見出しの下に、Example の見出しと Given・When・Then の箇条書きを並べる
    And 決定のカードの問いが「#13 をこのシナリオの案で計画してよいですか」になる
    And mcp__github__add_issue_comment を呼び出さない
