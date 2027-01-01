Feature: check-text-push

  @req-check-text-push-001
  Rule: check-text-push は、もし push の前の textlint の検査で、ブランチで変更した文書・コード・設定・`.feature` に違反があるなら、push を中止する

    @system-integration @scenario-check-text-push-001
    Scenario: 助詞「も」を 2 回使用した文書がブランチの commit にあると、push を中止する
      Given ブランチの commit に、助詞「も」を 2 回使用した文書がある
      When 開発者が、ブランチを push する
      Then push が中止される
      And 違反の位置が表示される
      And 助詞の重複が表示される

    @system-integration @scenario-check-text-push-002
    Scenario Outline: 助詞「も」を 2 回使用した<種類>がブランチの commit にあると、push を中止する
      Given ブランチの commit に、<場所>で助詞「も」を 2 回使用した<種類>がある
      When 開発者が、ブランチを push する
      Then push が中止される
      And 違反の位置が表示される
      And 助詞の重複が表示される

      Examples:
        | 種類   | 場所     |
        | コード | コメント |
        | 設定   | 値       |
