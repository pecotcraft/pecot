Feature: 信頼性

  @req-scenario-runs-reliability-001
  Rule: シナリオの step の GitHub への要求に、GitHub が一時的なエラー（HTTP の 500 番台）を返したときは、待ってから 2 回まで呼び直す。3 回続くか、ほかのエラーのときは、シナリオを失敗にする

    @component-integration
    Scenario: GitHub が 502 を 1 回返すと、PR の作成を呼び直し、シナリオを続行する
      Given GitHub が、PR の作成に、1 回目は 502 を、2 回目は成功を返す
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then PR の作成が、2 回送信される
      And シナリオが成功する

    @component-integration
    Scenario: GitHub が 502 を 3 回連続で返すと、PR の作成を 3 回送信して失敗する
      Given GitHub が、PR の作成に、3 回連続で 502 を返す
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then PR の作成が、3 回送信される
      And シナリオが失敗する

    @component-integration
    Scenario: GitHub が 404 を返すと、PR の作成を呼び直さずに失敗する
      Given GitHub が、PR の作成に 404 を返す
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then PR の作成が、1 回だけ送信される
      And シナリオが失敗する
