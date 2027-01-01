Feature: 文章の検査

  @GITHOOKS-HOOK-TEXT-001
  Rule: check-text は、もし commit の前の textlint の検査で、commit する文書・コード・設定・`.feature` に違反があるなら、commit を中止する

    @system-integration @GITHOOKS-HOOK-TEXT-001-001
    Scenario: 助詞「も」を 2 回使用した `.feature` を追加すると、commit を中止する
      Given 開発者が、シナリオの名前で助詞「も」を 2 回使用した `.feature` を追加している
      When 開発者が commit する
      Then commit が中止される
      And 違反の位置が表示される
      And 助詞の重複が表示される

    @system-integration @GITHOOKS-HOOK-TEXT-001-002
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

  @GITHOOKS-HOOK-TEXT-002
  Rule: check-text-push は、もし push の前の textlint の検査で、ブランチで変更した文書・コード・設定・`.feature` に違反があるなら、push を中止する

    @system-integration @GITHOOKS-HOOK-TEXT-002-001
    Scenario: 助詞「も」を 2 回使用した文書がブランチの commit にあると、push を中止する
      Given ブランチの commit に、助詞「も」を 2 回使用した文書がある
      When 開発者が、ブランチを push する
      Then push が中止される
      And 違反の位置が表示される
      And 助詞の重複が表示される

    @system-integration @GITHOOKS-HOOK-TEXT-002-002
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

  @GITHOOKS-HOOK-TEXT-003
  Rule: check-commit-text は、もし commit の前の textlint の検査でコミットメッセージに違反があるなら、commit を中止する

    @system-integration @GITHOOKS-HOOK-TEXT-003-001
    Scenario: 助詞「も」を 2 回使用したコミットメッセージがあると、commit を中止する
      Given コミットメッセージに、助詞「も」を 2 回使用した文がある
      When 開発者が commit する
      Then commit が中止される
      And 違反の位置が表示される
      And 助詞の重複が表示される
