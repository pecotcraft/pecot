Feature: シナリオの実行

  @REPO-COMMAND-SCENARIO_RUN-001
  Rule: テスト環境につなぐ target は、同じ project の `test-features` の対象外のシステムテストとシステム統合テストのシナリオを、eval を除いてすべて実行する

    @component @REPO-COMMAND-SCENARIO_RUN-001-001
    Scenario: 記録が無い eval とシステムテストがあると、テスト環境につなぐ target は、システムテストだけを実行する
      Given pecot-workflow に、実行の記録が無い eval のシナリオがある
      And pecot-workflow に、システムテストのシナリオがある
      When 開発者が、pecot-workflow のテスト環境につなぐ target を実行する
      Then システムテストのシナリオだけが実行される
      And Claude による評価が開始されない

    @system @REPO-COMMAND-SCENARIO_RUN-001-002
    Scenario: システムテストとコンポーネント統合テストのシナリオがあると、テスト環境につなぐ target は、システムテストだけを実行する
      Given システムテストのシナリオが 1 つある
      And 失敗するコンポーネント統合テストのシナリオが 1 つある
      When 開発者が、テスト環境につなぐ target を実行する
      Then 1 つのシナリオだけが実行される
      And 実行が成功する

    @system @REPO-COMMAND-SCENARIO_RUN-001-003
    Scenario: システムテストとシステム統合テストのシナリオがあると、テスト環境につなぐ target は、両方を実行する
      Given システムテストのシナリオが 1 つある
      And システム統合テストのシナリオが 1 つある
      When 開発者が、テスト環境につなぐ target を実行する
      Then 2 つのシナリオが実行される
      And 実行が成功する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-001-004
    Scenario: ci に GitHub のテスト環境につなぐシナリオとつながないシナリオがあると、ci のテスト環境につなぐ target は、つなぐシナリオだけを実行する
      Given ci に、GitHub のテスト環境につなぐシステム統合テストのシナリオがある
      And ci に、GitHub のテスト環境につながないシステム統合テストのシナリオがある
      When 開発者が、ci のテスト環境につなぐ target を実行する
      Then GitHub のテスト環境につなぐシナリオだけが実行される

    @component-integration @REPO-COMMAND-SCENARIO_RUN-001-005
    Scenario: ci に GitHub のテスト環境につなぐシナリオとつながないシナリオがあると、ci の `test-features` は、つながないシナリオだけを実行する
      Given ci に、GitHub のテスト環境につなぐシステム統合テストのシナリオがある
      And ci に、GitHub のテスト環境につながないシステム統合テストのシナリオがある
      When 開発者が、ci の `test-features` を実行する
      Then GitHub のテスト環境につながないシナリオだけが実行される

    @component-integration @REPO-COMMAND-SCENARIO_RUN-001-006
    Scenario: テスト環境につなぐ target がある ci 以外の project にシステムテストのシナリオがあると、`test-features` は、そのシナリオを実行しない
      Given コンポーネント統合テストのシナリオが 1 つある
      And 失敗するシステムテストのシナリオが 1 つある
      When 開発者が、テスト環境につなぐ target がある ci 以外の各 project で、`test-features` を実行する
      Then どの project でも、1 つのシナリオだけが実行される
      And どの project でも、実行が成功する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-001-007
    Scenario: テスト環境につなぐ target がある ci 以外の project にシステム統合テストのシナリオがあると、`test-features` は、そのシナリオを実行しない
      Given コンポーネント統合テストのシナリオが 1 つある
      And 失敗するシステム統合テストのシナリオが 1 つある
      When 開発者が、テスト環境につなぐ target がある ci 以外の各 project で、`test-features` を実行する
      Then どの project でも、1 つのシナリオだけが実行される
      And どの project でも、実行が成功する

  @REPO-COMMAND-SCENARIO_RUN-002
  Rule: テスト環境につなぐ target は、実行するシナリオの内容を変更していなければ、`.feature` を変更していても、前回の結果を使用する

    @component @REPO-COMMAND-SCENARIO_RUN-002-001
    Scenario: Rule の文と eval のシナリオだけを変更して push すると、前回の結果を使用する
      Given PR の CI で、テスト環境につなぐ target が成功している
      When 開発者が、Rule の文と eval のシナリオだけを変更して、PR に push する
      Then 前回の結果が使用される

    @component @REPO-COMMAND-SCENARIO_RUN-002-002
    Scenario: テスト環境につなぐ target が実行するシナリオの step を変更して push すると、シナリオを実行し直す
      Given PR の CI で、テスト環境につなぐ target が成功している
      When 開発者が、テスト環境につなぐ target が実行するシナリオの step を変更して、PR に push する
      Then 前回の結果が使用されない

    @component @REPO-COMMAND-SCENARIO_RUN-002-003
    Scenario: シナリオの step を変更した後に、前回の結果を使用できるかを CI が確認すると、シナリオを実行せずに終了する
      Given PR の CI で、テスト環境につなぐ target が成功している
      And その後に、開発者が、テスト環境につなぐ target が実行するシナリオの step を変更している
      When CI が、テスト環境を確保する前に、前回の結果を使用できるかを確認する
      Then シナリオが実行されない
      And 前回の結果を使用できないことが、CI に返る

  @REPO-COMMAND-SCENARIO_RUN-003
  Rule: テスト環境につなぐ target は、CI では、PR が変更した Scenario だけを実行する

    @component @REPO-COMMAND-SCENARIO_RUN-003-001
    Scenario: PR で 2 つのシナリオのうち 1 つを変更していると、変更したシナリオだけを実行する
      Given `.feature` に、テスト環境につなぐ target が実行するシナリオが 2 つある
      And 開発者が、PR のブランチで、そのうち 1 つのシナリオの step を変更している
      When 開発者が、変更を PR に push する
      Then 変更したシナリオだけが、実行の対象になる

    @component @REPO-COMMAND-SCENARIO_RUN-003-002
    Scenario: PR で Rule の文だけを変更していると、テスト環境のテストを実行しない
      Given 開発者が、PR のブランチで、Rule の文だけを変更している
      When 開発者が、変更を PR に push する
      Then 実行の対象になるシナリオが、1 つも無い

    @component @REPO-COMMAND-SCENARIO_RUN-003-003
    Scenario: PR でテスト環境につなぐ target が実行しないシナリオだけを変更していると、テスト環境のテストを実行しない
      Given 開発者が、PR のブランチで、テスト環境につなぐ target が実行しないシナリオだけを変更している
      When 開発者が、変更を PR に push する
      Then 実行の対象になるシナリオが、1 つも無い

  @REPO-COMMAND-SCENARIO_RUN-004
  Rule: テスト環境につなぐ target は、もし GitHub Actions の実行が失敗し、結論がシナリオの期待と異なるなら、失敗した step のログを job と step の名前とともに出力する

    @system @REPO-COMMAND-SCENARIO_RUN-004-001
    Scenario: 成功するはずのワークフローの実行が失敗すると、失敗した step のログを、job と step の名前とともに出力する
      Given シナリオに、ボードを同期するワークフローの実行が成功することの確認がある
      And テスト環境で、ボードを同期するワークフローの実行が失敗する
      And 失敗した step のログに、Issue をボードに書き込めなかったことが記載されている
      When 開発者が、ワークフローの実行を確認するシナリオを実行する
      Then 失敗した job と step の名前が出力される
      And 失敗した step のログの、Issue をボードに書き込めなかったことが出力される

  @REPO-COMMAND-SCENARIO_RUN-005
  Rule: テスト環境につなぐ target は、もし失敗した step のログを GitHub から取得できないなら、ログを取得できない理由を出力する

    @system @REPO-COMMAND-SCENARIO_RUN-005-001
    Scenario: 失敗した step のログが GitHub に無いと、実行の結論と、ログを取得できない理由を出力する
      Given シナリオに、ボードを同期するワークフローの実行が成功することの確認がある
      And テスト環境で、ボードを同期するワークフローの実行が失敗する
      And GitHub に、失敗した step のログが無い
      When 開発者が、ワークフローの実行を確認するシナリオを実行する
      Then 実行の結論として、失敗が出力される
      And ログを取得できない理由として、GitHub にログの無いことが出力される

  @REPO-COMMAND-SCENARIO_RUN-006
  Rule: `test-features` とテスト環境につなぐ target は、シナリオの実行が完了すると、結果を Cucumber Messages で出力する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-006-001
    Scenario: 成功するシナリオと失敗するシナリオを実行すると、2 つのシナリオの識別子と状態を、Cucumber Messages で出力する
      Given project に、成功するシナリオと失敗するシナリオが 1 つずつある
      When 開発者が、project の `test-features` を実行する
      Then 出力された Cucumber Messages に、2 つのシナリオの識別子がある
      And 成功したシナリオの状態が PASSED に、失敗したシナリオの状態が FAILED になる

  @REPO-COMMAND-SCENARIO_RUN-007
  Rule: シナリオの step が公式の GitHub MCP サーバと gh で実行する書き込みは、書き込み先がテスト環境のリポとボードでなければ、GitHub へ送る前に失敗とする。シナリオが作成したボードには書き込める

    @component-integration @REPO-COMMAND-SCENARIO_RUN-007-001
    Scenario: GitHub MCP サーバでテスト環境でないリポジトリに Issue を作成すると、GitHub へ送信せずに失敗する
      Given テスト環境のリポジトリが指定されている
      And シナリオに、GitHub MCP サーバで、テスト環境でないリポジトリに Issue を作成する操作がある
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then Issue の作成が、GitHub に送信されない
      And シナリオが、テスト環境の外への書き込みを理由に失敗する

    @component @REPO-COMMAND-SCENARIO_RUN-007-002
    Scenario: gh でテスト環境でないリポジトリに Issue を作成すると、gh を実行せずに失敗する
      Given テスト環境のリポジトリが指定されている
      And シナリオに、gh で、テスト環境でないリポジトリに Issue を作成する操作がある
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then シナリオが、gh の実行の前に、テスト環境の外への書き込みを理由に失敗する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-007-003
    Scenario: 書き込み先のリポジトリの owner を指定せずにコメントを投稿すると、GitHub へ送信せずに失敗する
      Given テスト環境のリポジトリが指定されている
      And シナリオに、書き込み先のリポジトリの owner を指定せずに、Issue にコメントを投稿する操作がある
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then コメントの投稿が、GitHub に送信されない
      And シナリオが、owner が指定されていないことを理由に失敗する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-007-004
    Scenario: テスト環境でないリポジトリの Issue を読み取ると、GitHub に送信する
      Given テスト環境のリポジトリが指定されている
      And シナリオに、テスト環境でないリポジトリの Issue を読み取る操作がある
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then Issue の読み取りが、GitHub に送信される
      And シナリオが成功する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-007-005
    Scenario: シナリオが作成したボードに項目を追加すると、GitHub に送信する
      Given テスト環境のリポジトリが指定されている
      And シナリオに、ボードを作成し、そのボードに項目を追加する操作がある
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then ボードの作成と項目の追加が、どちらも GitHub に送信される
      And シナリオが成功する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-007-006
    Scenario: テスト環境でないボードに項目を追加すると、GitHub へ送信せずに失敗する
      Given テスト環境のリポジトリが指定されている
      And シナリオに、テスト環境でないボードに項目を追加する操作がある
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then 項目の追加が、GitHub に送信されない
      And シナリオが、テスト環境の外への書き込みを理由に失敗する

  @REPO-COMMAND-SCENARIO_RUN-008
  Rule: テスト環境に書き込むシナリオは、題に実行ごとの接頭辞を付けて作成した Issue と PR を、シナリオの成否にかかわらず、終了時に閉じる。閉じられなければ、シナリオを失敗にする

    @component-integration @REPO-COMMAND-SCENARIO_RUN-008-001
    Scenario: シナリオが Issue と PR を 1 件ずつ作成していると、終了時に、作成した Issue と PR を閉じる
      Given テスト環境に、シナリオが題に実行ごとの接頭辞を付けて作成した Issue がある
      And テスト環境に、シナリオが題に実行ごとの接頭辞を付けて作成した PR がある
      When テスト環境に書き込むシナリオが終了する
      Then 作成した Issue と PR が、どちらも閉じられる

    @component-integration @REPO-COMMAND-SCENARIO_RUN-008-002
    Scenario: 終了時の片付けがあるシナリオの Then が失敗しても、片付けを実行する
      Given 終了時の片付けがあり、Then が失敗するシナリオがある
      When 開発者が、シナリオを実行する
      Then 実行が失敗する
      And 終了時の片付けが実行される

    @component-integration @REPO-COMMAND-SCENARIO_RUN-008-003
    Scenario: 終了時の片付けが失敗すると、Then が成功していても、シナリオを失敗にする
      Given 終了時の片付けが失敗し、Then が成功するシナリオがある
      When 開発者が、シナリオを実行する
      Then 実行が失敗する
      And 片付けの失敗の理由が表示される

  @REPO-COMMAND-SCENARIO_RUN-009
  Rule: `scenario-runs` は、もしシナリオの GitHub への要求が一時的なエラーになったなら、同じ要求を 2 回まで再送する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-009-001
    Scenario: GitHub が 502 を 1 回返すと、PR の作成を呼び直し、シナリオを続行する
      Given GitHub が、PR の作成に、1 回目は 502 を、2 回目は成功を返す
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then PR の作成が、2 回送信される
      And シナリオが成功する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-009-002
    Scenario: GitHub が Release の作成に本文が空のエラーを 1 回返すと、Release の作成を再送し、シナリオを続行する
      Given GitHub が、Release の作成に、1 回目は本文が空のエラーを、2 回目は成功を返す
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then Release の作成が、2 回送信される
      And シナリオが成功する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-009-003
    Scenario: GitHub との接続が Release の作成の途中で 1 回切断されると、Release の作成を再送し、シナリオを続行する
      Given GitHub との接続が、Release の作成の 1 回目の要求で切断される
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then Release の作成が、2 回送信される
      And シナリオが成功する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-009-004
    Scenario: GitHub がカードの追加に「Something went wrong while executing your query」のエラーを 1 回返すと、カードの追加を再送し、シナリオを続行する
      Given GitHub が、カードの追加に、1 回目は「Something went wrong while executing your query」のエラーを、2 回目は成功を返す
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then カードの追加が、2 回送信される
      And シナリオが成功する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-009-005
    Scenario: ボードに追加した直後のカードが 1 回見つからないと、カードの移動を再送し、シナリオを続行する
      Given シナリオに、ボードにカードを追加し、そのカードを Archived の列に移動する操作がある
      And ボードに追加した直後のカードが、1 回目の移動では見つからず、2 回目の移動では見つかる
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then カードの移動が、2 回送信される
      And カードが、Archived の列に移動する
      And シナリオが成功する

  @REPO-COMMAND-SCENARIO_RUN-010
  Rule: `scenario-runs` は、もし 2 回再送した要求も一時的なエラーになったなら、シナリオを失敗にする

    @component-integration @REPO-COMMAND-SCENARIO_RUN-010-001
    Scenario: GitHub が 502 を 3 回連続で返すと、PR の作成を 3 回送信して失敗する
      Given GitHub が、PR の作成に、3 回連続で 502 を返す
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then PR の作成が、3 回送信される
      And シナリオが失敗する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-010-002
    Scenario: ボードに追加した直後のカードが 3 回連続で見つからないと、カードの移動を 3 回送信して失敗する
      Given シナリオに、ボードにカードを追加し、そのカードを Archived の列に移動する操作がある
      And ボードに追加した直後のカードが、3 回連続で見つからない
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then カードの移動が、3 回送信される
      And シナリオが失敗する
      And シナリオのエラーに、`item_not_in_project` が表示される

  @REPO-COMMAND-SCENARIO_RUN-011
  Rule: `scenario-runs` は、もし要求が一時的でないエラーになったなら、再送せずにシナリオを失敗にする

    @component-integration @REPO-COMMAND-SCENARIO_RUN-011-001
    Scenario: GitHub が 404 を返すと、PR の作成を呼び直さずに失敗する
      Given GitHub が、PR の作成に 404 を返す
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then PR の作成が、1 回だけ送信される
      And シナリオが失敗する

  @REPO-COMMAND-SCENARIO_RUN-012
  Rule: `scenario-runs` は、もし GitHub が作成を完了した後にエラーを返したなら、作成されたものを使用してシナリオを続行する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-012-001
    Scenario: GitHub が Release の作成を完了した後に 502 を返すと、Release の作成を再送せずに、シナリオを続行する
      Given GitHub が、Release の作成を完了した後に 502 を返す
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then Release の作成が、1 回だけ送信される
      And シナリオが成功する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-012-002
    Scenario: GitHub がスタックへの PR の登録を完了した後に 500 のエラーを返すと、登録を再実行し、登録済みのスタックを使用してシナリオを続行する
      Given GitHub が、スタックへの PR の登録を完了した後に 500 のエラーを返す
      When 開発者が、PR をスタックに登録するシナリオを実行する
      Then スタックへの PR の登録が、2 回実行される
      And スタックが、1 つだけ作成される
      And シナリオが成功する

  @REPO-COMMAND-SCENARIO_RUN-013
  Rule: `scenario-runs` は、もしシナリオの `pecot-github-ops.yml` の操作が GitHub の一時的なエラーで失敗したなら、同じ操作を 2 回まで再実行する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-013-001
    Scenario: スタックへの PR の登録が GitHub の 500 のエラーで 1 回失敗すると、登録を再実行し、シナリオを続行する
      Given スタックへの PR の登録が、1 回目は GitHub の 500 のエラーで失敗し、2 回目は成功する
      When 開発者が、PR をスタックに登録するシナリオを実行する
      Then スタックへの PR の登録が、2 回実行される
      And シナリオが成功する

  @REPO-COMMAND-SCENARIO_RUN-014
  Rule: `scenario-runs` は、もし 2 回再実行した操作も GitHub の一時的なエラーで失敗したなら、シナリオを失敗にする

    @component-integration @REPO-COMMAND-SCENARIO_RUN-014-001
    Scenario: スタックへの PR の登録が GitHub の 500 のエラーで 3 回連続して失敗すると、登録を 3 回実行して失敗する
      Given スタックへの PR の登録が、3 回連続して GitHub の 500 のエラーで失敗する
      When 開発者が、PR をスタックに登録するシナリオを実行する
      Then スタックへの PR の登録が、3 回実行される
      And シナリオが失敗する

  @REPO-COMMAND-SCENARIO_RUN-015
  Rule: `scenario-runs` は、`pecot-github-ops.yml` の操作を再実行すると、失敗した実行の URL とエラーをテストの結果に添付する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-015-001
    Scenario: スタックへの PR の登録が GitHub の 500 のエラーで 1 回失敗すると、再実行が成功しても、失敗した実行の URL とエラーをテストの結果に添付する
      Given スタックへの PR の登録が、1 回目は GitHub の 500 のエラーで失敗し、2 回目は成功する
      When 開発者が、PR をスタックに登録するシナリオを実行する
      Then テストの結果に、1 回目の実行の URL が表示される
      And テストの結果に、1 回目の実行の 500 のエラーが表示される

  @REPO-COMMAND-SCENARIO_RUN-016
  Rule: `scenario-runs` は、もしシナリオの PR のマージの操作の後にワークフローの実行が作成されないなら、新しい PR を作成してマージを 1 回だけやり直す

    @component-integration @REPO-COMMAND-SCENARIO_RUN-016-001
    Scenario: 1 つ目の PR が 15 分以内にマージされないと、1 つ目の PR を閉じ、2 つ目の PR をマージしてシナリオを続行する
      Given GitHub が、1 つ目の PR を 15 分以内にマージしない
      And GitHub が、2 つ目の PR をマージし、ワークフローの実行を作成する
      When 開発者が、PR をマージするシナリオを実行する
      Then 1 つ目の PR が、マージされずに閉じる
      And 2 つ目の PR がマージされる
      And シナリオが成功する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-016-002
    Scenario: 1 つ目の PR のマージから 5 分以内にワークフローの実行が作成されないと、2 つ目の PR をマージしてシナリオを続行する
      Given GitHub が、1 つ目の PR をマージし、5 分以内にワークフローの実行を作成しない
      And GitHub が、2 つ目の PR をマージし、ワークフローの実行を作成する
      When 開発者が、PR をマージするシナリオを実行する
      Then 2 つ目の PR がマージされる
      And シナリオが成功する

  @REPO-COMMAND-SCENARIO_RUN-017
  Rule: `scenario-runs` は、もし 2 つ目の PR のマージの操作の後にもワークフローの実行が作成されないなら、シナリオを失敗にする

    @component-integration @REPO-COMMAND-SCENARIO_RUN-017-001
    Scenario: 2 つの PR がどちらも 15 分以内にマージされないと、3 つ目の PR を作成せずに失敗する
      Given GitHub が、どの PR もマージしない
      When 開発者が、PR をマージするシナリオを実行する
      Then PR が、2 つだけ作成される
      And シナリオが失敗する

  @REPO-COMMAND-SCENARIO_RUN-018
  Rule: `scenario-runs` は、もし 2 つ目の PR のマージの操作の後にもワークフローの実行が作成されないなら、PR ごとに、マージの有無とマージの後の実行の有無を CI のログに出力する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-018-001
    Scenario: 2 つの PR がどちらもマージされないと、2 つの PR の番号と「PR がマージされていません」を CI のログに出力する
      Given GitHub が、どの PR もマージしない
      When 開発者が、PR をマージするシナリオを実行する
      Then CI のログに、1 つ目の PR の番号と「PR がマージされていません」が表示される
      And CI のログに、2 つ目の PR の番号と「PR がマージされていません」が表示される

    @component-integration @REPO-COMMAND-SCENARIO_RUN-018-002
    Scenario: 2 つの PR のマージの後にどちらも実行が作成されないと、2 つの PR の番号と「マージ以後の pull_request の実行がありません」を CI のログに出力する
      Given GitHub が、どの PR もマージし、ワークフローの実行を作成しない
      When 開発者が、PR をマージするシナリオを実行する
      Then CI のログに、1 つ目の PR の番号と「マージ以後の pull_request の実行がありません」が表示される
      And CI のログに、2 つ目の PR の番号と「マージ以後の pull_request の実行がありません」が表示される

  @REPO-COMMAND-SCENARIO_RUN-019
  Rule: `scenario-runs` は、シナリオの PR のマージをやり直すと、1 つ目の PR の番号と、マージの有無とマージの後の実行の有無をテストの結果に添付する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-019-001
    Scenario: 1 つ目の PR がマージされないと、2 つ目の PR のマージが成功しても、1 つ目の PR の番号と「PR がマージされていません」をテストの結果に添付する
      Given GitHub が、1 つ目の PR をマージしない
      And GitHub が、2 つ目の PR をマージし、ワークフローの実行を作成する
      When 開発者が、PR をマージするシナリオを実行する
      Then テストの結果に、1 つ目の PR の番号が表示される
      And テストの結果に、「PR がマージされていません」が表示される

  @REPO-COMMAND-SCENARIO_RUN-020
  Rule: `scenario-runs` は、もしシナリオの PR がマージされないなら、PR がマージキューに追加された時刻と、必須のチェックの実行の状態を CI のログに出力する

    @component-integration @REPO-COMMAND-SCENARIO_RUN-020-001
    Scenario: PR がマージキューに追加された後、チェックが完了しないと、追加の時刻と、完了していないチェックの実行を CI のログに出力する
      Given GitHub が、1 つ目の PR をマージキューに追加し、マージしない
      And 1 つ目の PR のマージキューのチェックの実行が、完了していない
      When 開発者が、PR をマージするシナリオを実行する
      Then CI のログに、1 つ目の PR がマージキューに追加された時刻が表示される
      And CI のログに、完了していないチェックの実行が表示される

  @REPO-COMMAND-SCENARIO_RUN-021
  Rule: シナリオの結果に、シナリオのテストレベルのタグを記載する。テストレポートが、結果をテストレベルで分けて集計できるようにするため

    @component-integration @REPO-COMMAND-SCENARIO_RUN-021-001
    Scenario: システムテストのシナリオを実行すると、結果のテストレベルにシステムテストを記載する
      Given システムテストのシナリオが 1 つある
      When 開発者が、シナリオを実行する
      Then シナリオの結果のテストレベルに、システムテストが記載される
