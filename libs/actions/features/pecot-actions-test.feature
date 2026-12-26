Feature: テスト

  @req-pecot-actions-test-001
  Rule: 利用者のワークフローが実行する `actions/<処理>/dist` は、このリポジトリのソースをビルドした結果と一致する。`lint-dist` は、ソースをビルドした結果と異なる dist があると失敗し、そのファイルのパスを表示する

    @system-integration
    Scenario: ソースを変更して dist をコミットし忘れると、失敗する
      Given コミットされた `actions/session-finish/dist/index.mjs` と異なる内容を、ビルドが出力する
      When 開発者が `pnpm exec nx run pecot-actions:lint-dist` を実行する
        """
        pnpm exec nx run pecot-actions:lint-dist
        """
      Then `lint-dist` が失敗する
      And `lint-dist` が `actions/session-finish/dist/index.mjs` のパスを表示する

    @system-integration
    Scenario: 新しい action の dist をコミットし忘れると、失敗する
      Given ビルドが `actions/new-action/dist/index.mjs` を出力し、開発者がこのファイルをコミットしていない
      When 開発者が `pnpm exec nx run pecot-actions:lint-dist` を実行する
        """
        pnpm exec nx run pecot-actions:lint-dist
        """
      Then `lint-dist` が失敗する
      And `lint-dist` が `actions/new-action/dist/index.mjs` のパスを表示する

    @system-integration
    Scenario: ソースを削除した action の dist が残っていると、失敗する
      Given ソースの無い action の `actions/old-action/dist/index.mjs` がコミットされている
      And コミットされた `actions/session-finish/dist/index.mjs` と同じ内容を、ビルドが出力する
      When 開発者が `pnpm exec nx run pecot-actions:lint-dist` を実行する
        """
        pnpm exec nx run pecot-actions:lint-dist
        """
      Then `lint-dist` が失敗する
      And `lint-dist` が `actions/old-action/dist/index.mjs` のパスを表示する
      And `lint-dist` が `actions/session-finish/dist/index.mjs` のパスを表示しない

    @system-integration
    Scenario: ソースの変更をコミットしていなくても、dist がビルドした結果と同じ場合は成功する
      Given コミットされた `actions/session-finish/dist/index.mjs` と同じ内容を、ビルドが出力する
      And `libs/actions/src/session-finish.ts` に、コミットしていない変更がある
      When 開発者が `pnpm exec nx run pecot-actions:lint-dist` を実行する
        """
        pnpm exec nx run pecot-actions:lint-dist
        """
      Then `lint-dist` が成功する

    @system-integration
    Scenario: ソースと dist を変更していなければ、成功する
      Given コミットされた `actions/session-finish/dist/index.mjs` と同じ内容を、ビルドが出力する
      And ソースに、コミットしていない変更が無い
      When 開発者が `pnpm exec nx run pecot-actions:lint-dist` を実行する
        """
        pnpm exec nx run pecot-actions:lint-dist
        """
      Then `lint-dist` が成功する
