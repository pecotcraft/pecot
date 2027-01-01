Feature: check-version-plan-format

  @req-check-version-plan-format-001
  Rule: check-version-plan-format は、version plan のファイルが、CHANGELOG の項目 1 つになる形式でないと、commit を中止する。本文は 3 行と 200 字以内で、1 行は 100 字以内にする。frontmatter のキーは、`nx.json` の release group の名前にする

    @system @scenario-check-version-plan-format-001
    Scenario: 本文に見出しのある version plan を追加すると、commit を中止する
      Given 開発者が、本文に見出しのある version plan を追加している
      When 開発者が commit する
      Then commit が中止される
      And 「'#' 見出しが含まれています」が表示される

    @system @scenario-check-version-plan-format-002
    Scenario: frontmatter のキーが release group に無い `pecot-unknown` だと、commit を中止する
      Given 開発者が、frontmatter のキーが `pecot-unknown` の version plan を追加している
      When 開発者が commit する
      Then commit が中止される
      And 「frontmatter のキー 'pecot-unknown' は nx.json の release.groups にありません」が表示される
