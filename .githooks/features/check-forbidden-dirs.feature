Feature: check-forbidden-dirs

  @req-check-forbidden-dirs-001
  Rule: check-forbidden-dirs は、ルート直下の `work/` と `tmp/` のファイルを含む commit を中止する。`git add -f` で追加したファイルも中止する

    @system-integration
    Scenario: `git add -f` で追加した `tmp/` のファイルがあると、commit を中止する
      Given 開発者が、`git add -f tmp/memo.txt` を実行している
      When 開発者が `git commit` を実行する
        """
        .githooks/pre-commit/check-forbidden-dirs.sh
        """
      Then commit が中止される
      And `tmp/memo.txt` が表示される
