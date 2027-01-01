Feature: check-text

  @req-check-text-001
  Rule: check-text は、もし commit の前の textlint の検査で、commit する文書・コード・設定・`.feature` に違反があるなら、commit を中止する

    @system-integration @scenario-check-text-001
    Scenario: 助詞「も」を 2 回使用した `.feature` を追加すると、commit を中止する
      Given 開発者が、シナリオの名前で助詞「も」を 2 回使用した `.feature` を追加している
      When 開発者が commit する
      Then commit が中止される
      And 違反の位置が表示される
      And 助詞の重複が表示される

    @system-integration @scenario-check-text-002
    Scenario Outline: 助詞「も」を 2 回使用した<種類>を追加すると、commit を中止する
      Given 開発者が、<場所>で助詞「も」を 2 回使用した<種類>を追加している
      When 開発者が commit する
      Then commit が中止される
      And 違反の位置が表示される
      And 助詞の重複が表示される

      Examples:
        | 種類   | 場所     |
        | コード | コメント |
        | 設定   | 値       |
