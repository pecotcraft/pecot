@system-integration
Feature: dependabot-plans

  @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-001
  Rule: `dependabot-plans` は、利用者に配布する依存を更新する Dependabot の PR に、CHANGELOG に記載する version plan を、リリースグループごとに作成する

    @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-001-001
    Scenario: pecot-tools が利用者に配布する `commander` を更新すると、pecot-tools の version plan を作成する
      Given pecot-tools が、`commander` の 14.0.3 を利用者に配布している
      When Dependabot が、`commander` を 15.0.0 に更新する PR を作成する
      Then pecot-tools を patch に指定した version plan が、1 つだけ作成される
      And version plan の本文が「`commander` を 14.0.3 から 15.0.0 に更新。」になる

    @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-001-002
    Scenario: pecot-tools と pecot-workflow が利用者に配布する `commander` を更新すると、version plan をリリースグループごとに作成する
      Given pecot-tools と pecot-workflow が、`commander` の 1.0.0 を利用者に配布している
      When Dependabot が、`commander` を 1.1.0 に更新する PR を作成する
      Then pecot-tools と pecot-workflow の version plan が、1 つずつ作成される

    @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-001-003
    Scenario: 同じリリースグループの `commander` と `yaml` を別々の commit で更新すると、2 件の更新を 1 つの version plan に記載する
      Given pecot-tools が、`commander` と `yaml` の 1.0.0 を利用者に配布している
      When Dependabot が、`commander` と `yaml` を別々の commit で 1.1.0 に更新する PR を作成する
      Then pecot-tools を patch に指定した version plan が、1 つだけ作成される
      And version plan の本文の 1 行目が「依存パッケージを 2 件更新。」になる
      And version plan の本文の 2 行目が「`commander` を 1.0.0 から 1.1.0 に更新。」になる
      And version plan の本文の 3 行目が「`yaml` を 1.0.0 から 1.1.0 に更新。」になる

    @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-001-004
    Scenario: 利用者に配布する依存が使用する別のパッケージだけを更新すると、version plan を作成する
      Given pecot-tools が利用者に配布する依存が、別のパッケージを使用している
      When Dependabot が、その別のパッケージだけを更新する PR を作成する
      Then pecot-tools を patch に指定した version plan が、1 つだけ作成される

    @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-001-005
    Scenario: 開発用の `vitest` だけを更新すると、version plan を作成しない
      Given pecot-tools の開発用の依存に、`vitest` がある
      When Dependabot が、`vitest` だけを更新する PR を作成する
      Then version plan が作成されない
      And 「作らなかった dependabot の PR（開発用）: 1 件」が表示される

    @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-001-006
    Scenario: リポジトリのルートの `nx` だけを更新すると、version plan を作成しない
      Given リポジトリのルートの依存に、`nx` がある
      When Dependabot が、`nx` だけを更新する PR を作成する
      Then version plan が作成されない
      And 「作らなかった dependabot の PR（どの package にも当たらない）: 1 件」が表示される

    @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-001-007
    Scenario: npm パッケージが利用者の環境にインストールする `eslint` を更新すると、開発用の依存でも version plan を作成する
      Given pecot-visual の開発用の依存に、`eslint` がある
      And pecot-visual の npm パッケージが、`eslint` を利用者の環境にインストールする
      When Dependabot が、`eslint` だけを更新する PR を作成する
      Then pecot-visual を patch に指定した version plan が、1 つだけ作成される

  @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-002
  Rule: 配布する action の `dist` かワークフローが Dependabot の更新で変更されると、`dependabot-plans` は、開発用の依存の更新でも version plan を作成する

    @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-002-001
    Scenario: 開発用の `rollup` の更新で action の `dist` が変わると、pecot-actions の version plan を作成する
      Given pecot-actions の開発用の依存に、`rollup` がある
      And `rollup` の更新で、利用者に配布する action の `dist` が変わる
      When Dependabot が、`rollup` だけを更新する PR を作成する
      Then pecot-actions を patch に指定した version plan が、1 つだけ作成される

    @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-002-002
    Scenario: 開発用の `rollup` を更新しても action の `dist` が変わらないと、version plan を作成しない
      Given pecot-actions の開発用の依存に、`rollup` がある
      And `rollup` の更新で、利用者に配布する action の `dist` が変わらない
      When Dependabot が、`rollup` だけを更新する PR を作成する
      Then version plan が作成されない

    @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-002-003
    Scenario: 利用者に配布するワークフローが使用する action を更新すると、pecot-actions と pecot-workflow の version plan を作成する
      Given pecot-actions と pecot-workflow が利用者に配布するワークフローが、同じ action を使用している
      When Dependabot が、その action を更新する PR を作成する
      Then pecot-actions と pecot-workflow の version plan が、1 つずつ作成される

  @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-003
  Rule: `dependabot-plans` が作成する version plan は、開発者が作成する version plan と同じ形式の確認をパスする

    @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-003-001
    Scenario: 依存を 5 件更新すると、2 件の更新と残りの件数を version plan に記載する
      Given pecot-visual が、`a`・`b`・`c`・`d`・`e` の 1.0.0 を利用者に配布している
      When Dependabot が、5 件の依存を 1.1.0 に更新する PR を作成する
      Then version plan の本文が 3 行になる
      And version plan の本文の 1 行目が「依存パッケージを 5 件更新。」になる
      And version plan の本文の 2 行目が「`a` を 1.0.0 から 1.1.0 に更新。」になる
      And version plan の本文の 3 行目が「`b` を 1.0.0 から 1.1.0 に更新、ほか 3 件。」になる

  @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-004
  Rule: `dependabot-plans` は、開発者が修正した version plan を上書きしない

    @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-004-001
    Scenario: 開発者が version plan の本文を修正すると、修正した本文を上書きしない
      Given Dependabot の PR に、自動で作成した version plan がある
      When 開発者が、version plan の本文を修正して PR に push する
      Then version plan の本文が、開発者が修正した内容のままになる
      And 「作らなかった plan ファイル（既にある）: 1 件」が表示される

  @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-005
  Rule: 更新の一覧か `pnpm-lock.yaml` を読み取れないと、`dependabot-plans` は version plan を 1 つも作成せず、原因を表示して終了コード 1 で終了する

    @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-005-001
    Scenario: `pnpm-lock.yaml` が無いと、「pnpm-lock.yaml がありません」を表示して失敗する
      Given pecot-tools が利用者に配布する依存が、別のパッケージを使用している
      And リポジトリに、`pnpm-lock.yaml` が無い
      When Dependabot が、その別のパッケージだけを更新する PR を作成する
      Then Dependabot の commit と一緒に、「pnpm-lock.yaml がありません」が表示される
      And version plan の作成が、終了コード 1 で終了する
      And version plan が作成されない

  @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-006
  Rule: `dependabot-plans --check` は、更新が必要とする `<番号>-dependabot-deps*.md` が PR に無いと、不足のリリースグループを表示して終了コード 1 で終了する

    @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-006-001
    Scenario: 利用者に配布する依存を更新する PR に version plan が無いと、リリースグループの名前を表示して失敗する
      Given Dependabot の PR が、pecot-tools が利用者に配布する `commander` を更新している
      And PR に、開発者の commit が無い
      And PR に、version plan が無い
      When PR の必須のチェックが、version plan の不足を確認する
      Then Dependabot の commit と一緒に、「pecot-tools の version plan がありません」が表示される
      And 確認が、終了コード 1 で終了する
      And version plan が作成されない

    @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-006-002
    Scenario: 自動で作成した version plan が PR にあると、成功する
      Given Dependabot の PR が、pecot-tools が利用者に配布する `commander` を更新している
      And PR に、開発者の commit が無い
      And PR に、自動で作成した pecot-tools の version plan がある
      When PR の必須のチェックが、version plan の不足を確認する
      Then 確認が成功する

    @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-006-003
    Scenario: 開発者が version plan のファイル名を `5-commander.md` に変更すると、リリースグループの名前を表示して失敗する
      Given Dependabot の PR が、pecot-tools が利用者に配布する `commander` を更新している
      And 開発者が、pecot-tools の version plan のファイル名を `5-commander.md` に変更した
      When 開発者が、version plan の不足を確認する
      Then 「pecot-tools の version plan がありません」が表示される
      And 確認が、終了コード 1 で終了する

    @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-006-004
    Scenario: 開発用の `vitest` だけを更新する PR に version plan が無いと、成功する
      Given Dependabot の PR が、pecot-tools の開発用の `vitest` を更新している
      And PR に、開発者の commit が無い
      And PR に、version plan が無い
      When PR の必須のチェックが、version plan の不足を確認する
      Then 確認が成功する

    @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-006-005
    Scenario: action の `dist` を変更する PR に pecot-actions の version plan が無いと、`dist` の変更を表示して失敗する
      Given Dependabot の PR が、pecot-actions の開発用の `rollup` を更新している
      And PR に、開発者の commit が無い
      And PR に、build し直した action の `dist` がある
      And PR に、version plan が無い
      When PR の必須のチェックが、version plan の不足を確認する
      Then 「pecot-actions の version plan がありません」が表示される
      And 不足の原因として、action の `dist` の変更が表示される
      And 確認が、終了コード 1 で終了する

  @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-007
  Rule: `dependabot-plans --dry-run` は、version plan を PR に追加しないで、作成する version plan のパスと内容を表示する

    @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-007-001
    Scenario: version plan の内容を追加の前に確認すると、version plan を追加せずに、パスと本文を表示する
      Given Dependabot の PR が、pecot-tools が利用者に配布する `commander` を、14.0.3 から 15.0.0 に更新している
      When 開発者が、version plan の内容を追加の前に確認する
      Then version plan が、PR に追加されない
      And version plan のパスが表示される
      And 「`commander` を 14.0.3 から 15.0.0 に更新。」が表示される

  @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-008
  Rule: `dependabot-plans` は、引数が誤っていると、version plan を作成せずに、使い方を表示して終了コード 2 で終了する

    @NX_RELEASE-COMMAND-DEPENDABOT_PLANS-008-001
    Scenario: 比較の基準にするブランチを指定しないと、使い方を表示して失敗する
      Given Dependabot の PR が、pecot-tools が利用者に配布する `commander` を更新している
      When 開発者が、比較の基準にするブランチを指定せずに、version plan を作成する
      Then 「引数が誤っています」が表示される
      And 使い方が表示される
      And version plan の作成が、終了コード 2 で終了する
      And version plan が作成されない
