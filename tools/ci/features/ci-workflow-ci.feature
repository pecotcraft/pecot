Feature: CI

  @CI-WORKFLOW-CI-001
  Rule: CI は、シナリオの実行が完了すると、Cucumber Messages の結果を、実行の artifact に保存する

    @component-integration @CI-WORKFLOW-CI-001-001
    Scenario: PR の CI がシナリオを実行すると、Cucumber Messages のファイルを artifact からダウンロードできる
      Given シナリオを変更した PR がある
      When GitHub が、PR の CI を実行する
      Then CI の実行の artifact に、実行したシナリオの結果の Cucumber Messages のファイルがある

    @component-integration @CI-WORKFLOW-CI-001-002
    Scenario: PR の CI でシナリオが 1 つ失敗すると、失敗したシナリオの結果を artifact からダウンロードできる
      Given 失敗するシナリオを追加した PR がある
      When GitHub が、PR の CI を実行する
      Then CI の実行の artifact に、失敗したシナリオの結果の Cucumber Messages のファイルがある
