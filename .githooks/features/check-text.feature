Feature: check-text

  @req-check-text-001
  Rule: check-text は、もし commit する、`.textlintignore` に記載していない文書・コード・設定・`.feature` が文の規則に違反しているなら、commit を中止する

    @system-integration
    Scenario: 助詞「も」を 2 回使用した `.feature` を追加すると、commit を中止する
      Given 開発者が、`plugins/pecot-workflow/features/sample.feature` を追加している
      And `sample.feature` の Scenario の名前に、助詞「も」を 2 回使用した文がある
      When 開発者が `git commit` を実行する
        """
        .githooks/pre-commit/check-text.sh plugins/pecot-workflow/features/sample.feature
        """
      Then commit が中止される
      And 違反の行の番号と桁の番号と、規則の名前 `no-doubled-joshi` が表示される

    @system-integration
    Scenario Outline: 助詞「も」を 2 回使用した<種類>を追加すると、commit を中止する
      Given 開発者が、`<ファイル>` を追加している
      And `<ファイル>` の<場所>に、助詞「も」を 2 回使用した文がある
      When 開発者が `git commit` を実行する
        """
        .githooks/pre-commit/check-text.sh <ファイル>
        """
      Then commit が中止される
      And 違反の行の番号と桁の番号と、規則の名前 `no-doubled-joshi` が表示される

      Examples:
        | 種類   | ファイル                               | 場所     |
        | コード | plugins/pecot-tools/cli/src/sample.ts | コメント |
        | 設定   | .github/sample.yml                    | 値       |
