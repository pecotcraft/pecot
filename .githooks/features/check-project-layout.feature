Feature: check-project-layout

  @req-check-project-layout-001
  Rule: check-project-layout は、project の中のディレクトリの決まりに違反するファイルがあると、commit を中止する。確認する決まりは 3 つで、`project.json` の場所と、`scripts`・`lib` という名前のディレクトリと、プラグインの直下の `bin/` を対象にする

    @system-integration @scenario-check-project-layout-001
    Scenario: ci の project に `scripts` という名前のディレクトリを追加すると、commit を中止する
      Given 開発者が、ci の project に `scripts` という名前のディレクトリを追加している
      When 開発者が commit する
      Then commit が中止される
      And 「scripts・lib という名前のディレクトリは作れません」が表示される
      And 追加したディレクトリのパスが表示される

    @system-integration @scenario-check-project-layout-002
    Scenario: Spec Kit の `.specify/` に `scripts` という名前のディレクトリを追加すると、commit を中止しない
      Given 開発者が、Spec Kit の `.specify/` に `scripts` という名前のディレクトリを追加している
      When 開発者が commit する
      Then commit が作成される
