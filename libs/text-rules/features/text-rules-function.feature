Feature: 機能

  @req-text-rules-function-001
  Rule: text-rules は、もし文が textlint の preset-ai-writing か preset-ja-technical-writing の規則に違反するなら、違反を報告する

    @component-integration
    Scenario: `次世代の` があると、preset-ai-writing の `no-ai-hype-expressions` の違反を出力する
      Given 文書 `docs/guide.md` の 1 行目に、`次世代の検索機能です。` がある
      When 開発者が `pecot-text-lint docs/guide.md` を実行する
        """
        pecot-text-lint docs/guide.md
        """
      Then 標準出力が、`docs/guide.md:1:2 no-ai-hype-expressions` と理由の 1 行だけになる

    @component-integration
    Scenario: 助詞「は」を 2 回含む文があると、preset-ja-technical-writing の `no-doubled-joshi` の違反を出力する
      Given 文書 `docs/guide.md` の 1 行目に、`設定は利用者は変更できません。` がある
      When 開発者が `pecot-text-lint docs/guide.md` を実行する
        """
        pecot-text-lint docs/guide.md
        """
      Then 標準出力が、`docs/guide.md:1:8 no-doubled-joshi` と理由の 1 行だけになる
