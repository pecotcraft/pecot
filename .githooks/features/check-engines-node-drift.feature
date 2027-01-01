Feature: check-engines-node-drift

  @req-check-engines-node-drift-001
  Rule: check-engines-node-drift は、リポジトリのすべての `package.json` の `engines.node` を、hook に定義した 1 つの値にする。脆弱性のある Node.js のバージョンで実行させないために確認する

    @system-integration @scenario-check-engines-node-drift-001
    Scenario: pecot-tools の `engines.node` が、hook に定義した値と異なる `>=24` だと、commit を中止する
      Given pecot-tools の `package.json` の `engines.node` が、`>=24` になっている
      When 開発者が commit する
      Then commit が中止される
      And すべての `package.json` で一致させる値が表示される
      And pecot-tools の値の `>=24` が表示される

    @system-integration @scenario-check-engines-node-drift-002
    Scenario: `engines.node` の無い `package.json` を追加すると、commit を中止する
      Given 開発者が、`engines.node` の無い `package.json` を追加している
      When 開発者が commit する
      Then commit が中止される
      And `engines.node` の無い `package.json` のパスが表示される
