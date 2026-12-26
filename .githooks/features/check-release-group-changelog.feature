Feature: check-release-group-changelog

  @req-check-release-group-changelog-001
  Rule: check-release-group-changelog は、release group の CHANGELOG のファイルが無いか空のとき、commit を中止する。末尾が改行でないときも中止する。リリースが CHANGELOG の作成で失敗しないように確認する

    @system-integration
    Scenario: CHANGELOG の末尾が改行でないと、commit を中止する
      Given `plugins/pecot-tools/CHANGELOG.md` が、改行で終了していない
      When 開発者が `git commit` を実行する
        """
        .githooks/pre-commit/check-release-group-changelog.sh
        """
      Then commit が中止される
      And 「release group の CHANGELOG が nx release の前提を満たしていません」と、CHANGELOG のパスが表示される
