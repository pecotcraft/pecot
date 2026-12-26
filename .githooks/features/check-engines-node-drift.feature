Feature: check-engines-node-drift

  @req-check-engines-node-drift-001
  Rule: check-engines-node-drift は、リポジトリのすべての `package.json` の `engines.node` を、hook に定義した 1 つの値にする。脆弱性のある Node.js のバージョンで実行させないために確認する

    @system-integration
    Scenario: pecot-visual 以外の `package.json` の値が異なっても、commit を中止する
      Given `plugins/pecot-tools/package.json` の `engines.node` が、`>=24` になっている
      When 開発者が、その `package.json` を変更して `git commit` を実行する
        """
        .githooks/pre-commit/check-engines-node-drift.sh
        """
      Then commit が中止される
      And `engines.node drift detected` と、hook に定義した値と `>=24` が表示される

    @system-integration
    Scenario: `engines.node` の無い `package.json` があると、commit を中止する
      Given 開発者が、`engines.node` の無い `libs/sample/package.json` を追加している
      When 開発者が `git commit` を実行する
        """
        .githooks/pre-commit/check-engines-node-drift.sh
        """
      Then commit が中止される
      And `libs/sample/package.json: missing engines.node` が表示される
