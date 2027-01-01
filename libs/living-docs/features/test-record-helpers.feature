Feature: テストの記録のヘルパー

  @req-test-record-helpers-001
  Rule: テストの記録のヘルパーは、テストのステップ・説明・確認する ID・添付を、テストレポートに記録する

    @component-integration @scenario-test-record-helpers-001
    Scenario: テストが説明・確認する項目の ID・ステップ・添付を指定すると、そのテストの結果に 4 つとも記録する
      Given テストが、説明「合計を確認する」を指定している
      And 同じテストが、確認する項目の ID を指定している
      And 同じテストに、Given「条件」・When「操作」・Then「結果」のステップが、この順にある
      And 同じテストが、名前が「出力」で内容が「hello」の添付を指定している
      When 開発者が、nx でテストを実行する
      Then 結果の説明が、「合計を確認する」になる
      And 結果に、テストで指定した ID がある
      And 結果に、Given「条件」・When「操作」・Then「結果」のステップが、この順にある
      And 結果に、名前が「出力」で内容が「hello」の添付がある

    @component-integration @scenario-test-record-helpers-002
    Scenario: テストが確認する項目の ID を指定すると、ドキュメントサイトへのリンクを記録せずに、ID を記録する
      Given テストが、確認する項目の ID を指定している
      When 開発者が、nx でテストを実行する
      Then 結果に、テストで指定した ID がある
      And 結果に、ドキュメントサイトへのリンクが無い

  @req-test-record-helpers-002
  Rule: ステップの本体が失敗すると、ヘルパーは、そのステップを成功として記録せず、同じ例外をテストに伝える

    @component-integration @scenario-test-record-helpers-003
    Scenario: Then のステップで値の比較が失敗すると、テストが失敗し、Then のステップを失敗として記録する
      Given テストの Given と When のステップが、成功する内容になっている
      And 同じテストの Then のステップの値の比較が、失敗する内容になっている
      When 開発者が、nx でテストを実行する
      Then テストが失敗する
      And Then のステップが、失敗として記録される
      And Given と When のステップが、成功として記録される

  @req-test-record-helpers-003
  Rule: nx を使用せずに実行したテストでは、ヘルパーは、テストレポートの結果を記録せず、ステップの本体の結果をそのままテストに返す

    @component-integration @scenario-test-record-helpers-004
    Scenario: When のステップの返した値を確認するテストを、nx を使用せずに実行すると、テストが成功し、結果を記録しない
      Given テストが、説明・確認する項目の ID・ステップ・添付を指定している
      And 同じテストの Then のステップが、When のステップの返した値を確認している
      When 開発者が、nx を使用せずにテストを実行する
      Then テストの実行が成功する
      And 警告が表示されない
      And テストの結果が記録されない
