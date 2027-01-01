Feature: 機能

  @req-text-rules-function-001
  Rule: text-rules は、もし文が textlint の preset-ai-writing か preset-ja-technical-writing の規則に違反するなら、違反を報告する

    @component-integration @scenario-text-rules-function-001
    Scenario: 文書に `次世代の検索機能です。` があると、preset-ai-writing の規則が定める、誇張した表現の違反を報告する
      Given 文書に、`次世代の検索機能です。` がある
      When 開発者が、文書を text-rules で検査する
      Then `次世代の` だけに、誇張した表現の違反が報告される

    @component-integration @scenario-text-rules-function-002
    Scenario: 文書に `設定は利用者は変更できません。` があると、preset-ja-technical-writing の規則が定める、助詞の重複の違反を報告する
      Given 文書に、`設定は利用者は変更できません。` がある
      When 開発者が、文書を text-rules で検査する
      Then 2 つ目の「は」だけに、助詞の重複の違反が報告される
