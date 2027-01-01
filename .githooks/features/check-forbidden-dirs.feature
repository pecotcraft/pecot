Feature: check-forbidden-dirs

  @req-check-forbidden-dirs-001
  Rule: check-forbidden-dirs は、ルート直下の `work/` と `tmp/` のファイルを含む commit を中止する。`git add -f` で追加したファイルも中止する

    @system-integration @scenario-check-forbidden-dirs-001
    Scenario: `tmp/` のファイルを `git add -f` で追加すると、commit を中止する
      Given 開発者が、ルート直下の `tmp/` のファイルを `git add -f` で追加している
      When 開発者が commit する
      Then commit が中止される
      And 追加したファイルのパスが表示される
