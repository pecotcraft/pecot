Feature: テストの記録のヘルパー

  @req-test-record-helpers-001
  Rule: テストの記録のヘルパーは、テストのステップ・説明・確認する ID・添付を、テストレポートに記録する

    @component-integration
    Scenario: テストが呼び出したヘルパーの内容を、そのテストの結果に記録する
      Given テストが、`explains` に「合計を確認する」を渡している
      And 同じテストが、`verifies` に ID `PW-ISSUE-CREATE-01` を渡している
      And 同じテストが、`givenStep`・`whenStep`・`thenStep` を、名前「条件」「操作」「結果」で 1 回ずつ呼び出している
      And 同じテストが、`attachText` に名前「出力」と文字列 `hello` を渡している
      When 開発者が、nx で project `sample` の target `test-lib` を実行する
        """
        NX_TASK_TARGET_PROJECT=sample NX_TASK_TARGET_TARGET=test-lib node "$VITEST" run
        """
      Then そのテストの結果の説明が、「合計を確認する」になる
      And 結果に、値が `PW-ISSUE-CREATE-01` の tag がある
      And 結果のステップに、「条件」「操作」「結果」を含む 3 つが、この順にある
      And 結果に、名前が「出力」で中身が `hello` の添付がある

    @component-integration
    Scenario: `verifies` に ID `PW-ISSUE-CREATE-01` を指定すると、ドキュメントサイトへのリンクを記録せずに、tag `PW-ISSUE-CREATE-01` を記録する
      Given テストが、`verifies` に ID `PW-ISSUE-CREATE-01` を指定している
      When 開発者が、nx で project `sample` の target `test-lib` を実行する
        """
        NX_TASK_TARGET_PROJECT=sample NX_TASK_TARGET_TARGET=test-lib node "$VITEST" run
        """
      Then そのテストの結果に、値が `PW-ISSUE-CREATE-01` の tag がある
      And そのテストの結果に、ドキュメントサイトへのリンクが無い

  @req-test-record-helpers-002
  Rule: ステップの本体が失敗すると、ヘルパーは、そのステップを成功として記録せず、同じ例外をテストに伝える

    @component-integration
    Scenario: Then のステップの本体の比較が失敗すると、テストが失敗し、そのステップを失敗として記録する
      Given テストが、`givenStep`・`whenStep`・`thenStep` を、この順に 1 回ずつ呼び出している
      And `thenStep` の本体が、`expect(1).toBe(2)` を実行している
      When 開発者が、nx で project `sample` の target `test-lib` を実行する
        """
        NX_TASK_TARGET_PROJECT=sample NX_TASK_TARGET_TARGET=test-lib node "$VITEST" run
        """
      Then そのテストが失敗する
      And そのテストの結果の Then のステップの状態が、失敗になる
      And Given と When のステップの状態が、成功になる

  @req-test-record-helpers-003
  Rule: nx を使用せずに実行したテストでは、ヘルパーは、テストレポートの結果を記録せず、ステップの本体の結果をそのままテストに返す

    @component-integration
    Scenario: nx を使用せずに実行しても、ヘルパーを呼び出すテストが成功する
      Given テストが、`explains`・`verifies`・`givenStep`・`whenStep`・`thenStep`・`attachText` を呼び出している
      And `whenStep` の本体が 3 を返し、`thenStep` の本体が、その値が 3 であることを確認している
      When 開発者が、nx を使用せずに `vitest run` を実行する
        """
        node "$VITEST" run
        """
      Then テストが成功する
      And 警告を表示せず、project に `test-results` のディレクトリを作成しない
