Feature: check-project-layout

  @req-check-project-layout-001
  Rule: check-project-layout は、project の中のディレクトリの決まりに違反するファイルがあると、commit を中止する。確認する決まりは 3 つで、`project.json` の場所と、`scripts`・`lib` という名前のディレクトリと、プラグインの直下の `bin/` を対象にする

    @system-integration
    Scenario: `scripts` という名前のディレクトリを追加すると、commit を中止する
      Given 開発者が、`libs/ci/scripts/run.sh` を追加している
      When 開発者が `git commit` を実行する
        """
        .githooks/pre-commit/check-project-layout.sh
        """
      Then commit が中止される
      And 「scripts・lib という名前のディレクトリは作れません」と `libs/ci/scripts/` が表示される

    @system-integration
    Scenario: 名前を変更しない場所の `scripts` は、commit を中止しない
      Given 開発者が、`.specify/scripts/run.sh` を追加している
      When 開発者が `git commit` を実行する
        """
        .githooks/pre-commit/check-project-layout.sh
        """
      Then commit が作成される
