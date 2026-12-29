Feature: check-text-push

  @req-check-text-push-001
  Rule: check-text-push は、もしブランチで変更した、`.textlintignore` に記載していない文書・コード・設定・`.feature` が文の規則に違反しているなら、push を中止する

    @system-integration
    Scenario: 助詞「も」を 2 回使用した文書がブランチの commit にあると、push を中止する
      Given ブランチの commit に、`docs/guide.md` の追加がある
      And `docs/guide.md` に、助詞「も」を 2 回使用した文がある
      When 開発者が `git push` を実行する
        """
        .githooks/pre-push/check-text-push.sh
        """
      Then push が中止される
      And 違反の行の番号と桁の番号と、規則の名前 `no-doubled-joshi` が表示される

    @system-integration
    Scenario Outline: 助詞「も」を 2 回使用した<種類>がブランチの commit にあると、push を中止する
      Given ブランチの commit に、`<ファイル>` の追加がある
      And `<ファイル>` の<場所>に、助詞「も」を 2 回使用した文がある
      When 開発者が `git push` を実行する
        """
        .githooks/pre-push/check-text-push.sh
        """
      Then push が中止される
      And 違反の行の番号と桁の番号と、規則の名前 `no-doubled-joshi` が表示される

      Examples:
        | 種類   | ファイル                               | 場所     |
        | コード | plugins/pecot-tools/cli/src/sample.ts | コメント |
        | 設定   | .github/sample.yml                    | 値       |
