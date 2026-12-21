Feature: .feature の文の規則
  開発者は、CUJ のテストの .feature の Scenario と step の文に、ほかのテストの題や説明と同じ文の規則をかけたい

  @req-feature-text-001
  Rule: .feature の題・説明・step の文・コメントを、ほかのテストの文字列と同じ文の規則で検査する

    @component
    Scenario: Scenario の名前の違反を、ファイルの行と桁で報告する
      Given .feature の 3 行目の Scenario の名前に、助詞「も」を 2 回含む文がある
      When その .feature を文の規則にかける
        """
        sample.feature
        """
      Then 3 行目の、2 つ目の「も」の桁で no-doubled-joshi の違反が報告される

    @component
    Scenario: step の文の違反を報告する
      Given .feature の Given の step に、101 字の文がある
      When その .feature を文の規則にかける
        """
        sample.feature
        """
      Then その step の行で sentence-length の違反が報告される

    @component
    Scenario: Feature の説明とコメントの違反を報告する
      Given Feature の説明の行と、# で始まるコメントの行に、それぞれ違反がある
      When その .feature を文の規則にかける
        """
        sample.feature
        """
      Then 2 つの行のそれぞれで違反が報告される

  @req-feature-text-002
  Rule: doc string と表のセルの中身は、テストが製品に渡す入力なので検査しない

    @component
    Scenario: doc string の中の違反は報告しない
      Given step の doc string に、101 字の文がある
      When その .feature を文の規則にかける
        """
        sample.feature
        """
      Then 違反は報告されない

    @component
    Scenario: 表のセルの中の違反は報告しない
      Given step の表のセルに、101 字の文がある
      When その .feature を文の規則にかける
        """
        sample.feature
        """
      Then 違反は報告されない

  @req-feature-text-003
  Rule: pre-commit と push の検査が、違反のある .feature を止める

    @component-integration
    Scenario: 違反のある .feature を check-text.sh に渡すと、違反の行を示して失敗で終わる
      Given plugins/pecot-workflow/cli/tests/features/ の .feature の Scenario の名前に、助詞「も」を 2 回含む文がある
      When 開発者が .githooks/pre-commit/check-text.sh にその .feature を渡して実行する
        """
        .githooks/pre-commit/check-text.sh plugins/pecot-workflow/cli/tests/features/sample.feature
        """
      Then 終了コード 1 で終わる
      And 違反した行が、no-doubled-joshi の規則名とともに出力される

    @component-integration
    Scenario: push の範囲に違反のある .feature があると、check-text-push が失敗で終わる
      Given ブランチの commit に、違反のある .feature が含まれる
      When 開発者がそのブランチを push する
        """
        git push origin feature
        """
      Then 終了コード 1 で終わる
      And 違反した行が出力される

  @req-feature-text-004
  Rule: 構文の誤りで読めない .feature は、通さずに失敗として報告する

    @component
    Scenario: Feature の行の無い .feature は、読めない行と理由を示して失敗で終わる
      Given Feature の行が無く、Scenario の行から始まる .feature がある
      When その .feature を文の規則にかける
        """
        sample.feature
        """
      Then 読めない行の番号と、パーサが示す理由を含むエラーが報告される
