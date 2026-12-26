Feature: check-root-entries

  @req-check-root-entries-001
  Rule: check-root-entries は、ルート直下のディレクトリを、`actions`・`libs`・`plugins`・`specs` と、名前の先頭が `.` のディレクトリだけにする

    @system-integration
    Scenario: 名前の先頭が `.` のディレクトリを追加しても、commit を中止しない
      Given 開発者が、ルート直下に `.tools/run.sh` を追加している
      When 開発者が `git commit` を実行する
        """
        .githooks/pre-commit/check-root-entries.sh
        """
      Then commit が作成される
