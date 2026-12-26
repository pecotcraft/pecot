Feature: check-version-plan-format

  @req-check-version-plan-format-001
  Rule: check-version-plan-format は、version plan のファイルが、CHANGELOG の項目 1 つになる形式でないと、commit を中止する。本文は 3 行と 200 字以内で、1 行は 100 字以内にする。frontmatter のキーは、`nx.json` の release group の名前にする

    @system
    Scenario: 本文に見出しのある version plan を追加すると、commit を中止する
      Given 開発者が、本文に `## 変更` の行のある version plan を追加している
      When 開発者が `git commit` を実行する
        """
        .githooks/pre-commit/check-version-plan-format.sh .nx/version-plans/1641-sample.md
        """
      Then commit が中止される
      And 「'#' 見出しが含まれています」と表示される

    @system
    Scenario: frontmatter のキーが release group の名前でないと、commit を中止する
      Given 開発者が、frontmatter のキーが `pecot-unknown` の version plan を追加している
      When 開発者が `git commit` を実行する
        """
        .githooks/pre-commit/check-version-plan-format.sh .nx/version-plans/1641-sample.md
        """
      Then commit が中止される
      And 「frontmatter のキー 'pecot-unknown' は nx.json の release.groups にありません」と表示される
