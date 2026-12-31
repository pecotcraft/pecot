Feature: 信頼性

  @req-text-rules-reliability-001
  Rule: ファイルを検査できないと、違反がない場合と区別して、ファイルのパスと理由を標準エラーに出力し、終了コード 2 で終了する

    @system @scenario-text-rules-reliability-001
    Scenario: 違反のある文書と存在しない文書を一緒に検査すると、違反と、検査できない理由を出力し、終了コード 2 で終了する
      Given 違反のある文書がある
      And 検査する 2 つ目の文書が存在しない
      When 開発者が、2 つの文書を text-rules で検査する
      Then 1 つ目の文書の違反が報告される
      And 標準エラーに、2 つ目の文書のパスと、存在しないことを示す理由が出力される
      And 終了コード 2 で終了する

    @system @scenario-text-rules-reliability-002
    Scenario: .feature に Feature の行が無いと、構文の誤りの行と理由を出力し、終了コード 2 で終了する
      Given Feature の行が無く、Scenario の行から始まる .feature がある
      When 開発者が、.feature を text-rules で検査する
      Then 標準エラーに、.feature のパスと、構文の誤りの行と理由が出力される
      And 終了コード 2 で終了する
