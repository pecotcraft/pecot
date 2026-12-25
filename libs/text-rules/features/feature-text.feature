Feature: .feature の文の規則

  @req-feature-text-003
  Rule: pre-commit と push の検査が、違反のある .feature を止める

    @component-integration
    Scenario: 違反のある .feature を check-text.sh に渡すと、違反の行を示して失敗で終わる
      Given plugins/pecot-workflow/features/ の .feature の Scenario の名前に、助詞「も」を 2 回含む文がある
      When 開発者が .githooks/pre-commit/check-text.sh にその .feature を渡して実行する
        """
        .githooks/pre-commit/check-text.sh plugins/pecot-workflow/features/sample.feature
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
