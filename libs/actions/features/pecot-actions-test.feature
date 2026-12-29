Feature: テスト

  @req-pecot-actions-test-001
  Rule: `lint-dist` は、もし利用者のワークフローが実行する `actions/<処理>/dist` が、このリポジトリのソースをビルドした結果と異なるなら、失敗する

    @system-integration
    Scenario: ソースを変更して dist をコミットし忘れると、失敗する
      Given コミットされた `actions/session-finish/dist/index.mjs` と異なる内容を、ビルドが出力する
      When 開発者が `pnpm exec nx run pecot-actions:lint-dist` を実行する
        """
        pnpm exec nx run pecot-actions:lint-dist
        """
      Then `lint-dist` が失敗する

    @system
    Scenario: `new-action` のソースを追加して dist をコミットし忘れると、`lint-dist` が失敗する
      Given 開発者が、action `new-action` のソースを追加した
      And `actions/new-action/dist/index.mjs` が、コミットされていない
      When 開発者が `pnpm exec nx run pecot-actions:lint-dist` を実行する
        """
        pnpm exec nx run pecot-actions:lint-dist
        """
      Then `lint-dist` が失敗する

    @system-integration
    Scenario: ソースを削除した `old-action` の dist があると、`lint-dist` が失敗する
      Given ソースの無い action の `actions/old-action/dist/index.mjs` がコミットされている
      And コミットされた `actions/session-finish/dist/index.mjs` と同じ内容を、ビルドが出力する
      When 開発者が `pnpm exec nx run pecot-actions:lint-dist` を実行する
        """
        pnpm exec nx run pecot-actions:lint-dist
        """
      Then `lint-dist` が失敗する

    @system-integration
    Scenario: ソースの変更をコミットしていなくても、dist がビルドした結果と同じ場合は成功する
      Given コミットされた `actions/session-finish/dist/index.mjs` と同じ内容を、ビルドが出力する
      And `libs/actions/src/session-finish.ts` に、コミットしていない変更がある
      When 開発者が `pnpm exec nx run pecot-actions:lint-dist` を実行する
        """
        pnpm exec nx run pecot-actions:lint-dist
        """
      Then `lint-dist` が成功する

    @system
    Scenario: ソースと dist を変更していなければ、成功する
      Given コミットされた `actions/session-finish/dist/index.mjs` と同じ内容を、ビルドが出力する
      And ソースに、コミットしていない変更が無い
      When 開発者が `pnpm exec nx run pecot-actions:lint-dist` を実行する
        """
        pnpm exec nx run pecot-actions:lint-dist
        """
      Then `lint-dist` が成功する

  @req-pecot-actions-test-004
  Rule: `lint-dist` は、もし利用者のワークフローが実行する `actions/<処理>/dist` が、このリポジトリのソースをビルドした結果と異なるなら、異なるファイルのパスをすべて表示する

    @system
    Scenario: 変更した `session-finish` と追加した `new-action` の dist をコミットし忘れると、両方の `dist/index.mjs` のパスを表示する
      Given 開発者が、action `session-finish` のソースを変更した
      And 開発者が、action `new-action` のソースを追加した
      And `session-finish` と `new-action` の dist の変更が、コミットされていない
      When 開発者が `pnpm exec nx run pecot-actions:lint-dist` を実行する
        """
        pnpm exec nx run pecot-actions:lint-dist
        """
      Then `actions/session-finish/dist/index.mjs` のパスが表示される
      And `actions/new-action/dist/index.mjs` のパスが表示される

    @system-integration
    Scenario: `new-action` の dist をコミットし忘れると、`actions/new-action/dist/index.mjs` のパスを表示する
      Given ビルドが `actions/new-action/dist/index.mjs` を出力し、開発者がこのファイルをコミットしていない
      When 開発者が `pnpm exec nx run pecot-actions:lint-dist` を実行する
        """
        pnpm exec nx run pecot-actions:lint-dist
        """
      Then `actions/new-action/dist/index.mjs` のパスが表示される

    @system-integration
    Scenario: ソースを削除した `old-action` の dist があると、`actions/old-action/dist/index.mjs` のパスを表示する
      Given ソースの無い action の `actions/old-action/dist/index.mjs` がコミットされている
      And コミットされた `actions/session-finish/dist/index.mjs` と同じ内容を、ビルドが出力する
      When 開発者が `pnpm exec nx run pecot-actions:lint-dist` を実行する
        """
        pnpm exec nx run pecot-actions:lint-dist
        """
      Then `actions/old-action/dist/index.mjs` のパスが表示される
      And `lint-dist` が `actions/session-finish/dist/index.mjs` のパスを表示しない

  @req-pecot-actions-test-002
  Rule: `lint-workflows` は、`actions/workflows/` のワークフローと、pecot-workflow が利用者に配布する写しが同じ場合に成功する。異なる場合は失敗し、異なるファイルの名前と、写しを更新するコマンドを表示する

    @system
    Scenario: ワークフローを変更して写しを更新していないと、失敗する
      Given 開発者が `actions/workflows/pecot-review.yml` を変更している
      And pecot-workflow が利用者に配布する写しの `pecot-review.yml` は、変更の前のまま残っている
      When 開発者が `pnpm exec nx run pecot-actions:lint-workflows` を実行する
        """
        pnpm exec nx run pecot-actions:lint-workflows
        """
      Then `lint-workflows` が失敗する
      And `pecot-review.yml` と `pnpm --dir libs/actions run sync-templates --write` が表示される

    @system
    Scenario: 写しにだけあるファイルが残っていると、失敗する
      Given pecot-workflow が利用者に配布する写しとして、`actions/workflows/` と対応しない `pecot-old.yml` がある
      When 開発者が `pnpm exec nx run pecot-actions:lint-workflows` を実行する
        """
        pnpm exec nx run pecot-actions:lint-workflows
        """
      Then `lint-workflows` が失敗する
      And `pecot-old.yml` が表示される

    @system
    Scenario: 表示されたコマンドで写しを更新すると、成功する
      Given 開発者が `actions/workflows/pecot-review.yml` を変更している
      And 開発者が `pnpm --dir libs/actions run sync-templates --write` を実行している
      When 開発者が `pnpm exec nx run pecot-actions:lint-workflows` を実行する
        """
        pnpm exec nx run pecot-actions:lint-workflows
        """
      Then `lint-workflows` が成功する

    @system
    Scenario: 表示されたコマンドを実行すると、写しにだけあるファイルが削除され、成功する
      Given pecot-workflow が利用者に配布する写しとして、`actions/workflows/` と対応しない `pecot-old.yml` がある
      And 開発者が `pnpm --dir libs/actions run sync-templates --write` を実行している
      When 開発者が `pnpm exec nx run pecot-actions:lint-workflows` を実行する
        """
        pnpm exec nx run pecot-actions:lint-workflows
        """
      Then 写しの `pecot-old.yml` が削除されている
      And `lint-workflows` が成功する

  @req-pecot-actions-test-003
  Rule: `lint-interface` は、`libs/actions/interface/generated.json` が、`action.yml` から作成し直した結果と同じ場合に成功する。異なる場合は失敗し、`generated.json` を更新するコマンドを表示する

    @system
    Scenario: `action.yml` の入力の説明を変更して `generated.json` を更新していないと、失敗する
      Given 開発者が `actions/board-sync/action.yml` の入力 `project` の説明を変更している
      And `libs/actions/interface/generated.json` は、変更の前のまま残っている
      When 開発者が `pnpm exec nx run pecot-actions:lint-interface` を実行する
        """
        pnpm exec nx run pecot-actions:lint-interface
        """
      Then `lint-interface` が失敗する
      And `is stale` と `pnpm --dir libs/actions exec tsx bin/export-interface.ts --write` が表示される

    @system
    Scenario: 表示されたコマンドで `generated.json` を更新すると、成功する
      Given 開発者が `actions/board-sync/action.yml` の入力 `project` の説明を変更している
      And 開発者が `pnpm --dir libs/actions exec tsx bin/export-interface.ts --write` を実行している
      When 開発者が `pnpm exec nx run pecot-actions:lint-interface` を実行する
        """
        pnpm exec nx run pecot-actions:lint-interface
        """
      Then `lint-interface` が成功する
