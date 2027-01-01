Feature: check-release-group-changelog

  @req-check-release-group-changelog-001
  Rule: check-release-group-changelog は、release group の CHANGELOG のファイルが無いか空のとき、commit を中止する。末尾が改行でないときも中止する。リリースが CHANGELOG の作成で失敗しないように確認する

    @system-integration @scenario-check-release-group-changelog-001
    Scenario: CHANGELOG の末尾が改行でないと、commit を中止する
      Given pecot-tools の CHANGELOG の末尾が、改行ではない
      When 開発者が commit する
      Then commit が中止される
      And 「release group の CHANGELOG が nx release の前提を満たしていません」が表示される
      And その CHANGELOG のパスが表示される
