Feature: 外部インタフェース

  @req-githooks-external-interface-001
  Rule: commit と push のときに動く hook は、リポジトリの決まりに違反する変更を中止し、違反の箇所と理由を表示する

    @system-integration @scenario-githooks-external-interface-001
    Scenario: ルート直下に許可の一覧に無い `tools/` のディレクトリを追加すると、commit を中止する
      Given 開発者が、ルート直下に `tools/` のディレクトリを追加している
      When 開発者が commit する
      Then commit が中止される
      And 「ルート直下に、許可の一覧に無いディレクトリがあります」が表示される
      And 追加したディレクトリのパスが表示される

    @system-integration @scenario-githooks-external-interface-002
    Scenario: version plan の無いブランチを push すると、push を中止する
      Given ブランチで、pecot-tools のコードを変更している
      And ブランチに、version plan が無い
      When 開発者が、ブランチを push する
      Then push が中止される
      And 「release group [pecot-tools] のファイルを変更していますが」が表示される

    @system-integration @scenario-githooks-external-interface-003
    Scenario: main のブランチで commit すると、commit を中止する
      Given 開発者が、main のブランチにいる
      When 開発者が commit する
      Then commit が中止される
      And 「main ブランチへの直接コミットは禁止されています」が表示される
