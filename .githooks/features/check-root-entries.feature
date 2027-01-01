Feature: check-root-entries

  @req-check-root-entries-001
  Rule: check-root-entries は、ルート直下のディレクトリを、`actions`・`libs`・`plugins`・`specs` と、名前の先頭が `.` のディレクトリだけにする

    @system-integration @scenario-check-root-entries-001
    Scenario: ルート直下に `.tools/` のディレクトリを追加すると、commit を中止しない
      Given 開発者が、ルート直下に `.tools/` のディレクトリを追加している
      When 開発者が commit する
      Then commit が作成される
