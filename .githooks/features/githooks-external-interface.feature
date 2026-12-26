Feature: 外部インタフェース

  @req-githooks-external-interface-001
  Rule: commit と push のときに動く hook は、リポジトリの決まりに違反する変更を中止し、違反の箇所と理由を表示する

    @system-integration
    Scenario: ルート直下に許可の一覧に無いディレクトリを追加すると、commit を中止する
      Given 開発者が、ルート直下に `tools/run.sh` を追加している
      When 開発者が `git commit` を実行する
        """
        .githooks/pre-commit/check-root-entries.sh
        """
      Then commit が中止される
      And 「ルート直下に、許可の一覧に無いディレクトリがあります」と `tools/` が表示される

    @system-integration
    Scenario: version plan の無いブランチを push すると、push を中止する
      Given ブランチが、`plugins/pecot-tools/cli/src/` のファイルを変更している
      And ブランチに、version plan のファイルが無い
      When 開発者が `git push` を実行する
        """
        .githooks/pre-push/check-version-plan-required.sh
        """
      Then push が中止される
      And `release group [pecot-tools] のファイルを変更していますが` と表示される

    @system-integration
    Scenario: main で commit すると、commit を中止する
      Given 開発者が、main のブランチにいる
      When 開発者が `git commit` を実行する
        """
        .githooks/commit-msg/check-direct-commit.sh .git/COMMIT_EDITMSG
        """
      Then commit が中止される
      And 「main ブランチへの直接コミットは禁止されています」と表示される
