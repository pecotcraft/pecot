Feature: 信頼性

  @PV-ALL-RELIABILITY-001
  Rule: ファイルを検査できないと、違反がない場合と区別して、ファイルのパスと理由を標準エラーに出力し、終了コード 2 で終了する

    @system @PV-ALL-RELIABILITY-001-001
    Scenario: 違反のある文書と存在しない文書を一緒に検査すると、違反と、検査できない理由を出力し、終了コード 2 で終了する
      Given 違反のある文書がある
      And 検査する 2 つ目の文書が存在しない
      When 開発者が、2 つの文書を text-rules で検査する
      Then 1 つ目の文書の違反が報告される
      And 標準エラーに、2 つ目の文書のパスと、存在しないことを示す理由が出力される
      And 終了コード 2 で終了する

    @system @PV-ALL-RELIABILITY-001-002
    Scenario: .feature に Feature の行が無いと、構文の誤りの行と理由を出力し、終了コード 2 で終了する
      Given Feature の行が無く、Scenario の行から始まる .feature がある
      When 開発者が、.feature を text-rules で検査する
      Then 標準エラーに、.feature のパスと、構文の誤りの行と理由が出力される
      And 終了コード 2 で終了する

  @PV-ALL-RELIABILITY-002
  Rule: ツールの呼び出しが失敗しても、MCP サーバは終了せず、次の呼び出しに応答する

    @component-integration @PV-ALL-RELIABILITY-002-001
    Scenario: ツールがエラーを返した後も、次の呼び出しは成功する
        Given エージェントが、存在しない図の変換を要求し、エラーを受け取っている
        And draw.io の図が保存されている
        When エージェントが、同じ接続で、図を変換する
        Then エラーは返らない
        And 図を表示する draw.io の URL が返る
