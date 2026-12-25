Feature: 信頼性

  @req-text-rules-reliability-001
  Rule: ファイルを検査できないと、違反がない場合と区別して、ファイルのパスと理由を標準エラーに出力し、終了コード 2 で終了する

    @system
    Scenario: 存在しないファイルを一緒に指定すると、違反と理由の両方を出力し、終了コード 2 で終了する
      Given `docs/bad.md` に違反のある文があり、`docs/none.md` は存在しない
      When 開発者が `pecot-text-lint docs/bad.md docs/none.md` を実行する
        """
        pecot-text-lint docs/bad.md docs/none.md
        """
      Then `docs/bad.md` の違反が標準出力に出力される
      And 標準エラーに、`docs/none.md` と、存在しないことを示す理由が出力される
      And 終了コード 2 で終了する

    @system
    Scenario: 構文の誤りがある .feature は、行番号と理由を出力し、終了コード 2 で終了する
      Given Feature の行が無く、Scenario の行から始まる `sample.feature` がある
      When 開発者が `pecot-text-lint sample.feature` を実行する
        """
        pecot-text-lint sample.feature
        """
      Then 標準エラーに、`sample.feature` と、構文の誤りの行番号と理由が出力される
      And 終了コード 2 で終了する
