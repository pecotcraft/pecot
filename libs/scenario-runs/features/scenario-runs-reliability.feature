Feature: 信頼性

  @req-scenario-runs-reliability-001
  Rule: `scenario-runs` は、もしシナリオの GitHub への要求が一時的なエラーになったなら、同じ要求を 2 回まで再送する

    @component-integration @scenario-scenario-runs-reliability-001
    Scenario: GitHub が 502 を 1 回返すと、PR の作成を呼び直し、シナリオを続行する
      Given GitHub が、PR の作成に、1 回目は 502 を、2 回目は成功を返す
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then PR の作成が、2 回送信される
      And シナリオが成功する

    @component-integration @scenario-scenario-runs-reliability-002
    Scenario: GitHub が Release の作成に本文が空のエラーを 1 回返すと、Release の作成を再送し、シナリオを続行する
      Given GitHub が、Release の作成に、1 回目は本文が空のエラーを、2 回目は成功を返す
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then Release の作成が、2 回送信される
      And シナリオが成功する

    @component-integration @scenario-scenario-runs-reliability-003
    Scenario: GitHub との接続が Release の作成の途中で 1 回切断されると、Release の作成を再送し、シナリオを続行する
      Given GitHub との接続が、Release の作成の 1 回目の要求で切断される
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then Release の作成が、2 回送信される
      And シナリオが成功する

  @req-scenario-runs-reliability-002
  Rule: `scenario-runs` は、もし 2 回再送した要求も一時的なエラーになったなら、シナリオを失敗にする

    @component-integration @scenario-scenario-runs-reliability-004
    Scenario: GitHub が 502 を 3 回連続で返すと、PR の作成を 3 回送信して失敗する
      Given GitHub が、PR の作成に、3 回連続で 502 を返す
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then PR の作成が、3 回送信される
      And シナリオが失敗する

  @req-scenario-runs-reliability-003
  Rule: `scenario-runs` は、もし要求が一時的でないエラーになったなら、再送せずにシナリオを失敗にする

    @component-integration @scenario-scenario-runs-reliability-005
    Scenario: GitHub が 404 を返すと、PR の作成を呼び直さずに失敗する
      Given GitHub が、PR の作成に 404 を返す
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then PR の作成が、1 回だけ送信される
      And シナリオが失敗する

  @req-scenario-runs-reliability-004
  Rule: `scenario-runs` は、もし GitHub が作成を完了した後にエラーを返したなら、作成されたものを使用してシナリオを続行する

    @component-integration @scenario-scenario-runs-reliability-006
    Scenario: GitHub が Release の作成を完了した後に 502 を返すと、Release の作成を再送せずに、シナリオを続行する
      Given GitHub が、Release の作成を完了した後に 502 を返す
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then Release の作成が、1 回だけ送信される
      And シナリオが成功する
