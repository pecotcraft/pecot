Feature: テスト

  @req-pecot-actions-test-001
  Rule: `lint-dist` は、もし利用者のワークフローが実行する `actions/<処理>/dist` が、このリポジトリのソースをビルドした結果と異なるなら、失敗する

    @system-integration @scenario-pecot-actions-test-001
    Scenario: ソースを変更して dist をコミットし忘れると、`lint-dist` が失敗する
      Given コミットされた dist が、ソースをビルドした結果と異なっている
      When 開発者が、`lint-dist` を実行する
      Then `lint-dist` が失敗する

    @system @scenario-pecot-actions-test-002
    Scenario: 新しい action のソースを追加して dist をコミットし忘れると、`lint-dist` が失敗する
      Given 開発者が、action `new-action` のソースを追加した
      And `new-action` の dist が、コミットされていない
      When 開発者が、`lint-dist` を実行する
      Then `lint-dist` が失敗する

    @system-integration @scenario-pecot-actions-test-003
    Scenario: ソースを削除した action の dist があると、`lint-dist` が失敗する
      Given ソースの無い action `old-action` の dist が、コミットされている
      And ほかの action の dist が、ソースをビルドした結果と同じになっている
      When 開発者が、`lint-dist` を実行する
      Then `lint-dist` が失敗する

    @system-integration @scenario-pecot-actions-test-004
    Scenario: ソースの変更をコミットしていなくても、dist がビルドした結果と同じだと、`lint-dist` は成功する
      Given コミットされた dist が、ソースをビルドした結果と同じになっている
      And ソースに、コミットしていない変更がある
      When 開発者が、`lint-dist` を実行する
      Then `lint-dist` が成功する

    @system @scenario-pecot-actions-test-005
    Scenario: ソースと dist を変更していないと、`lint-dist` は成功する
      Given コミットされた dist が、ソースをビルドした結果と同じになっている
      And ソースに、コミットしていない変更は無い
      When 開発者が、`lint-dist` を実行する
      Then `lint-dist` が成功する

  @req-pecot-actions-test-004
  Rule: `lint-dist` は、もし利用者のワークフローが実行する `actions/<処理>/dist` が、このリポジトリのソースをビルドした結果と異なるなら、異なるファイルのパスをすべて表示する

    @system @scenario-pecot-actions-test-006
    Scenario: 変更した `session-finish` と追加した `new-action` の dist をコミットし忘れると、両方の `dist/index.mjs` のパスを表示する
      Given 開発者が、action `session-finish` のソースを変更した
      And 開発者が、action `new-action` のソースを追加した
      And `session-finish` と `new-action` の dist が、コミットされていない
      When 開発者が、`lint-dist` を実行する
      Then `actions/session-finish/dist/index.mjs` のパスが表示される
      And `actions/new-action/dist/index.mjs` のパスが表示される

    @system-integration @scenario-pecot-actions-test-007
    Scenario: `new-action` の dist をコミットし忘れると、`actions/new-action/dist/index.mjs` のパスを表示する
      Given 開発者が、action `new-action` のソースを追加した
      And `new-action` の dist が、コミットされていない
      When 開発者が、`lint-dist` を実行する
      Then `actions/new-action/dist/index.mjs` のパスが表示される

    @system-integration @scenario-pecot-actions-test-008
    Scenario: ソースを削除した `old-action` の dist があると、`actions/old-action/dist/index.mjs` のパスだけを表示する
      Given ソースの無い action `old-action` の dist が、コミットされている
      And ほかの action の dist が、ソースをビルドした結果と同じになっている
      When 開発者が、`lint-dist` を実行する
      Then `actions/old-action/dist/index.mjs` のパスが表示される
      And ほかの action の dist のパスは表示されない

  @req-pecot-actions-test-002
  Rule: `lint-workflows` は、`actions/workflows/` のワークフローと、pecot-workflow が利用者に配布する写しが同じ場合に成功する。異なる場合は失敗し、異なるファイルの名前と、写しを更新するコマンドを表示する

    @system @scenario-pecot-actions-test-009
    Scenario: ワークフローを変更して写しを更新していないと、`lint-workflows` が失敗する
      Given 開発者が、レビューのワークフローを変更した
      And 利用者に配布する写しは、変更の前のまま残っている
      When 開発者が、`lint-workflows` を実行する
      Then `lint-workflows` が失敗する
      And `pecot-review.yml` が表示される
      And `pnpm --dir libs/actions run sync-templates --write` が表示される

    @system @scenario-pecot-actions-test-010
    Scenario: 写しにだけあるファイルが残っていると、`lint-workflows` が失敗する
      Given 利用者に配布する写しとして、元のワークフローの無い `pecot-old.yml` がある
      When 開発者が、`lint-workflows` を実行する
      Then `lint-workflows` が失敗する
      And `pecot-old.yml` が表示される

    @system @scenario-pecot-actions-test-011
    Scenario: 表示されたコマンドで写しを更新すると、`lint-workflows` が成功する
      Given 開発者が、レビューのワークフローを変更した
      And 開発者が、表示されたコマンドで写しを更新した
      When 開発者が、`lint-workflows` を実行する
      Then `lint-workflows` が成功する

    @system @scenario-pecot-actions-test-012
    Scenario: 表示されたコマンドで写しを更新すると、写しにだけあるファイルが削除される
      Given 利用者に配布する写しとして、元のワークフローの無い `pecot-old.yml` がある
      And 開発者が、表示されたコマンドで写しを更新した
      When 開発者が、`lint-workflows` を実行する
      Then 写しの `pecot-old.yml` が削除されている
      And `lint-workflows` が成功する

  @req-pecot-actions-test-003
  Rule: `lint-interface` は、`libs/actions/interface/generated.json` が、`action.yml` から作成し直した結果と同じ場合に成功する。異なる場合は失敗し、`generated.json` を更新するコマンドを表示する

    @system @scenario-pecot-actions-test-013
    Scenario: action の入力の説明を変更して `generated.json` を更新していないと、`lint-interface` が失敗する
      Given 開発者が、action の入力の説明を変更した
      And `generated.json` は、変更の前のまま残っている
      When 開発者が、`lint-interface` を実行する
      Then `lint-interface` が失敗する
      And `is stale` が表示される
      And `pnpm --dir libs/actions exec tsx bin/export-interface.ts --write` が表示される

    @system @scenario-pecot-actions-test-014
    Scenario: 表示されたコマンドで `generated.json` を更新すると、`lint-interface` が成功する
      Given 開発者が、action の入力の説明を変更した
      And 開発者が、表示されたコマンドで `generated.json` を更新した
      When 開発者が、`lint-interface` を実行する
      Then `lint-interface` が成功する
