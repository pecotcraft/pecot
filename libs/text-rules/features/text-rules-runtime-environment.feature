Feature: 情報システム稼働環境

  @req-text-rules-runtime-environment-001
  Rule: 実行するリポジトリに textlint の設定ファイルがあっても、その設定を使用せずに、同じ規則で検査する

    @system @scenario-text-rules-runtime-environment-001
    Scenario: 利用者のリポジトリの textlint の設定で助詞の重複の規則が無効になっていると、その設定を使用せずに、助詞の重複の違反を報告する
      Given 利用者のリポジトリの textlint の設定で、助詞の重複の規則が無効になっている
      And 同じリポジトリの文書に、助詞「も」を 2 回含む文がある
      When pecot-visual のファイルの検査が、文書を text-rules で検査する
      Then 2 つ目の「も」に、助詞の重複の違反が報告される
