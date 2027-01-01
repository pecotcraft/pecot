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

    @component-integration @scenario-scenario-runs-reliability-007
    Scenario: GitHub がカードの追加に「Something went wrong while executing your query」のエラーを 1 回返すと、カードの追加を再送し、シナリオを続行する
      Given GitHub が、カードの追加に、1 回目は「Something went wrong while executing your query」のエラーを、2 回目は成功を返す
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then カードの追加が、2 回送信される
      And シナリオが成功する

    @component-integration @scenario-scenario-runs-reliability-019
    Scenario: ボードに追加した直後のカードが 1 回見つからないと、カードの移動を再送し、シナリオを続行する
      Given シナリオに、ボードにカードを追加し、そのカードを Archived の列に移動する操作がある
      And ボードに追加した直後のカードが、1 回目の移動では見つからず、2 回目の移動では見つかる
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then カードの移動が、2 回送信される
      And カードが、Archived の列に移動する
      And シナリオが成功する

  @req-scenario-runs-reliability-002
  Rule: `scenario-runs` は、もし 2 回再送した要求も一時的なエラーになったなら、シナリオを失敗にする

    @component-integration @scenario-scenario-runs-reliability-004
    Scenario: GitHub が 502 を 3 回連続で返すと、PR の作成を 3 回送信して失敗する
      Given GitHub が、PR の作成に、3 回連続で 502 を返す
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then PR の作成が、3 回送信される
      And シナリオが失敗する

    @component-integration @scenario-scenario-runs-reliability-020
    Scenario: ボードに追加した直後のカードが 3 回連続で見つからないと、カードの移動を 3 回送信して失敗する
      Given シナリオに、ボードにカードを追加し、そのカードを Archived の列に移動する操作がある
      And ボードに追加した直後のカードが、3 回連続で見つからない
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then カードの移動が、3 回送信される
      And シナリオが失敗する
      And シナリオのエラーに、`item_not_in_project` が表示される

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

    @component-integration @scenario-scenario-runs-reliability-008
    Scenario: GitHub がスタックへの PR の登録を完了した後に 500 のエラーを返すと、登録を再実行し、登録済みのスタックを使用してシナリオを続行する
      Given GitHub が、スタックへの PR の登録を完了した後に 500 のエラーを返す
      When 開発者が、PR をスタックに登録するシナリオを実行する
      Then スタックへの PR の登録が、2 回実行される
      And スタックが、1 つだけ作成される
      And シナリオが成功する

  @req-scenario-runs-reliability-005
  Rule: `scenario-runs` は、もしシナリオの `pecot-github-ops.yml` の操作が GitHub の一時的なエラーで失敗したなら、同じ操作を 2 回まで再実行する

    @component-integration @scenario-scenario-runs-reliability-009
    Scenario: スタックへの PR の登録が GitHub の 500 のエラーで 1 回失敗すると、登録を再実行し、シナリオを続行する
      Given スタックへの PR の登録が、1 回目は GitHub の 500 のエラーで失敗し、2 回目は成功する
      When 開発者が、PR をスタックに登録するシナリオを実行する
      Then スタックへの PR の登録が、2 回実行される
      And シナリオが成功する

  @req-scenario-runs-reliability-006
  Rule: `scenario-runs` は、もし 2 回再実行した操作も GitHub の一時的なエラーで失敗したなら、シナリオを失敗にする

    @component-integration @scenario-scenario-runs-reliability-010
    Scenario: スタックへの PR の登録が GitHub の 500 のエラーで 3 回連続して失敗すると、登録を 3 回実行して失敗する
      Given スタックへの PR の登録が、3 回連続して GitHub の 500 のエラーで失敗する
      When 開発者が、PR をスタックに登録するシナリオを実行する
      Then スタックへの PR の登録が、3 回実行される
      And シナリオが失敗する

  @req-scenario-runs-reliability-007
  Rule: `scenario-runs` は、`pecot-github-ops.yml` の操作を再実行すると、失敗した実行の URL とエラーをテストの結果に添付する

    @component-integration @scenario-scenario-runs-reliability-011
    Scenario: スタックへの PR の登録が GitHub の 500 のエラーで 1 回失敗すると、再実行が成功しても、失敗した実行の URL とエラーをテストの結果に添付する
      Given スタックへの PR の登録が、1 回目は GitHub の 500 のエラーで失敗し、2 回目は成功する
      When 開発者が、PR をスタックに登録するシナリオを実行する
      Then テストの結果に、1 回目の実行の URL が表示される
      And テストの結果に、1 回目の実行の 500 のエラーが表示される

  @req-scenario-runs-reliability-008
  Rule: `scenario-runs` は、もしシナリオの PR のマージの操作の後にワークフローの実行が作成されないなら、新しい PR を作成してマージを 1 回だけやり直す

    @component-integration @scenario-scenario-runs-reliability-012
    Scenario: 1 つ目の PR が 15 分以内にマージされないと、1 つ目の PR を閉じ、2 つ目の PR をマージしてシナリオを続行する
      Given GitHub が、1 つ目の PR を 15 分以内にマージしない
      And GitHub が、2 つ目の PR をマージし、ワークフローの実行を作成する
      When 開発者が、PR をマージするシナリオを実行する
      Then 1 つ目の PR が、マージされずに閉じる
      And 2 つ目の PR がマージされる
      And シナリオが成功する

    @component-integration @scenario-scenario-runs-reliability-013
    Scenario: 1 つ目の PR のマージから 5 分以内にワークフローの実行が作成されないと、2 つ目の PR をマージしてシナリオを続行する
      Given GitHub が、1 つ目の PR をマージし、5 分以内にワークフローの実行を作成しない
      And GitHub が、2 つ目の PR をマージし、ワークフローの実行を作成する
      When 開発者が、PR をマージするシナリオを実行する
      Then 2 つ目の PR がマージされる
      And シナリオが成功する

  @req-scenario-runs-reliability-009
  Rule: `scenario-runs` は、もし 2 つ目の PR のマージの操作の後にもワークフローの実行が作成されないなら、シナリオを失敗にする

    @component-integration @scenario-scenario-runs-reliability-014
    Scenario: 2 つの PR がどちらも 15 分以内にマージされないと、3 つ目の PR を作成せずに失敗する
      Given GitHub が、どの PR もマージしない
      When 開発者が、PR をマージするシナリオを実行する
      Then PR が、2 つだけ作成される
      And シナリオが失敗する

  @req-scenario-runs-reliability-010
  Rule: `scenario-runs` は、もし 2 つ目の PR のマージの操作の後にもワークフローの実行が作成されないなら、PR ごとに、マージの有無とマージの後の実行の有無を CI のログに出力する

    @component-integration @scenario-scenario-runs-reliability-015
    Scenario: 2 つの PR がどちらもマージされないと、2 つの PR の番号と「PR がマージされていません」を CI のログに出力する
      Given GitHub が、どの PR もマージしない
      When 開発者が、PR をマージするシナリオを実行する
      Then CI のログに、1 つ目の PR の番号と「PR がマージされていません」が表示される
      And CI のログに、2 つ目の PR の番号と「PR がマージされていません」が表示される

    @component-integration @scenario-scenario-runs-reliability-016
    Scenario: 2 つの PR のマージの後にどちらも実行が作成されないと、2 つの PR の番号と「マージ以後の pull_request の実行がありません」を CI のログに出力する
      Given GitHub が、どの PR もマージし、ワークフローの実行を作成しない
      When 開発者が、PR をマージするシナリオを実行する
      Then CI のログに、1 つ目の PR の番号と「マージ以後の pull_request の実行がありません」が表示される
      And CI のログに、2 つ目の PR の番号と「マージ以後の pull_request の実行がありません」が表示される

  @req-scenario-runs-reliability-011
  Rule: `scenario-runs` は、シナリオの PR のマージをやり直すと、1 つ目の PR の番号と、マージの有無とマージの後の実行の有無をテストの結果に添付する

    @component-integration @scenario-scenario-runs-reliability-017
    Scenario: 1 つ目の PR がマージされないと、2 つ目の PR のマージが成功しても、1 つ目の PR の番号と「PR がマージされていません」をテストの結果に添付する
      Given GitHub が、1 つ目の PR をマージしない
      And GitHub が、2 つ目の PR をマージし、ワークフローの実行を作成する
      When 開発者が、PR をマージするシナリオを実行する
      Then テストの結果に、1 つ目の PR の番号が表示される
      And テストの結果に、「PR がマージされていません」が表示される

  @req-scenario-runs-reliability-012
  Rule: `scenario-runs` は、もしシナリオの PR がマージされないなら、PR がマージキューに追加された時刻と、必須のチェックの実行の状態を CI のログに出力する

    @component-integration @scenario-scenario-runs-reliability-018
    Scenario: PR がマージキューに追加された後、チェックが完了しないと、追加の時刻と、完了していないチェックの実行を CI のログに出力する
      Given GitHub が、1 つ目の PR をマージキューに追加し、マージしない
      And 1 つ目の PR のマージキューのチェックの実行が、完了していない
      When 開発者が、PR をマージするシナリオを実行する
      Then CI のログに、1 つ目の PR がマージキューに追加された時刻が表示される
      And CI のログに、完了していないチェックの実行が表示される
