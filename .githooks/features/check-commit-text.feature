Feature: check-commit-text

  @req-check-commit-text-001
  Rule: check-commit-text は、もし commit の前の textlint の検査でコミットメッセージに違反があるなら、commit を中止する

    @system-integration @scenario-check-commit-text-001
    Scenario: 助詞「も」を 2 回使用したコミットメッセージがあると、commit を中止する
      Given コミットメッセージに、助詞「も」を 2 回使用した文がある
      When 開発者が commit する
      Then commit が中止される
      And 違反の位置が表示される
      And 助詞の重複が表示される
