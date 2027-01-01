Feature: version plan の検査

  @GITHOOKS-HOOK-VERSION_PLAN-001
  Rule: check-version-plan-format は、version plan のファイルが、CHANGELOG の項目 1 つになる形式でないと、commit を中止する。本文は 3 行と 200 字以内で、1 行は 100 字以内にする。frontmatter のキーは、`nx.json` の release group の名前にする

    @system @GITHOOKS-HOOK-VERSION_PLAN-001-001
    Scenario: 本文に見出しのある version plan を追加すると、commit を中止する
      Given 開発者が、本文に見出しのある version plan を追加している
      When 開発者が commit する
      Then commit が中止される
      And 「'#' 見出しが含まれています」が表示される

    @system @GITHOOKS-HOOK-VERSION_PLAN-001-002
    Scenario: frontmatter のキーが release group に無い `pecot-unknown` だと、commit を中止する
      Given 開発者が、frontmatter のキーが `pecot-unknown` の version plan を追加している
      When 開発者が commit する
      Then commit が中止される
      And 「frontmatter のキー 'pecot-unknown' は nx.json の release.groups にありません」が表示される

  @GITHOOKS-HOOK-VERSION_PLAN-002
  Rule: check-release-group-changelog は、release group の CHANGELOG のファイルが無いか空のとき、commit を中止する。末尾が改行でないときも中止する。リリースが CHANGELOG の作成で失敗しないように確認する

    @system-integration @GITHOOKS-HOOK-VERSION_PLAN-002-001
    Scenario: CHANGELOG の末尾が改行でないと、commit を中止する
      Given pecot-tools の CHANGELOG の末尾が、改行ではない
      When 開発者が commit する
      Then commit が中止される
      And 「release group の CHANGELOG が nx release の前提を満たしていません」が表示される
      And その CHANGELOG のパスが表示される
