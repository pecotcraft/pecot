Feature: シナリオの実行

  @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-001
  Rule: テスト環境につなぐ target は、同じ project の `test-features` の対象外のシステムテストとシステム統合テストのシナリオを、eval を除いてすべて実行する

    @component @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-001-001
    Scenario: 記録が無い eval とシステムテストがあると、テスト環境につなぐ target は、システムテストだけを実行する
      Given pecot-workflow に、実行の記録が無い eval のシナリオがある
      And pecot-workflow に、システムテストのシナリオがある
      When 開発者が、pecot-workflow のテスト環境につなぐ target を実行する
      Then システムテストのシナリオだけが実行される
      And Claude による評価が開始されない

    @system @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-001-002
    Scenario: システムテストとコンポーネント統合テストのシナリオがあると、テスト環境につなぐ target は、システムテストだけを実行する
      Given システムテストのシナリオが 1 つある
      And 失敗するコンポーネント統合テストのシナリオが 1 つある
      When 開発者が、テスト環境につなぐ target を実行する
      Then 1 つのシナリオだけが実行される
      And 実行が成功する

    @system @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-001-003
    Scenario: システムテストとシステム統合テストのシナリオがあると、テスト環境につなぐ target は、両方を実行する
      Given システムテストのシナリオが 1 つある
      And システム統合テストのシナリオが 1 つある
      When 開発者が、テスト環境につなぐ target を実行する
      Then 2 つのシナリオが実行される
      And 実行が成功する

    @component-integration @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-001-004
    Scenario: ci に GitHub のテスト環境につなぐシナリオとつながないシナリオがあると、ci のテスト環境につなぐ target は、つなぐシナリオだけを実行する
      Given ci に、GitHub のテスト環境につなぐシステム統合テストのシナリオがある
      And ci に、GitHub のテスト環境につながないシステム統合テストのシナリオがある
      When 開発者が、ci のテスト環境につなぐ target を実行する
      Then GitHub のテスト環境につなぐシナリオだけが実行される

    @component-integration @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-001-005
    Scenario: ci に GitHub のテスト環境につなぐシナリオとつながないシナリオがあると、ci の `test-features` は、つながないシナリオだけを実行する
      Given ci に、GitHub のテスト環境につなぐシステム統合テストのシナリオがある
      And ci に、GitHub のテスト環境につながないシステム統合テストのシナリオがある
      When 開発者が、ci の `test-features` を実行する
      Then GitHub のテスト環境につながないシナリオだけが実行される

    @component-integration @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-001-006
    Scenario: テスト環境につなぐ target がある ci 以外の project にシステムテストのシナリオがあると、`test-features` は、そのシナリオを実行しない
      Given コンポーネント統合テストのシナリオが 1 つある
      And 失敗するシステムテストのシナリオが 1 つある
      When 開発者が、テスト環境につなぐ target がある ci 以外の各 project で、`test-features` を実行する
      Then どの project でも、1 つのシナリオだけが実行される
      And どの project でも、実行が成功する

    @component-integration @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-001-007
    Scenario: テスト環境につなぐ target がある ci 以外の project にシステム統合テストのシナリオがあると、`test-features` は、そのシナリオを実行しない
      Given コンポーネント統合テストのシナリオが 1 つある
      And 失敗するシステム統合テストのシナリオが 1 つある
      When 開発者が、テスト環境につなぐ target がある ci 以外の各 project で、`test-features` を実行する
      Then どの project でも、1 つのシナリオだけが実行される
      And どの project でも、実行が成功する

  @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-002
  Rule: テスト環境につなぐ target は、実行するシナリオの内容を変更していなければ、`.feature` を変更していても、前回の結果を使用する

    @component @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-002-001
    Scenario: Rule の文と eval のシナリオだけを変更して push すると、前回の結果を使用する
      Given PR の CI で、テスト環境につなぐ target が成功している
      When 開発者が、Rule の文と eval のシナリオだけを変更して、PR に push する
      Then 前回の結果が使用される

    @component @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-002-002
    Scenario: テスト環境につなぐ target が実行するシナリオの step を変更して push すると、シナリオを実行し直す
      Given PR の CI で、テスト環境につなぐ target が成功している
      When 開発者が、テスト環境につなぐ target が実行するシナリオの step を変更して、PR に push する
      Then 前回の結果が使用されない

    @component @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-002-003
    Scenario: シナリオの step を変更した後に、前回の結果を使用できるかを CI が確認すると、シナリオを実行せずに終了する
      Given PR の CI で、テスト環境につなぐ target が成功している
      And その後に、開発者が、テスト環境につなぐ target が実行するシナリオの step を変更している
      When CI が、テスト環境を確保する前に、前回の結果を使用できるかを確認する
      Then シナリオが実行されない
      And 前回の結果を使用できないことが、CI に返る

  @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-003
  Rule: テスト環境につなぐ target は、CI では、PR が変更した Scenario だけを実行する

    @component @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-003-001
    Scenario: PR で 2 つのシナリオのうち 1 つを変更していると、変更したシナリオだけを実行する
      Given `.feature` に、テスト環境につなぐ target が実行するシナリオが 2 つある
      And 開発者が、PR のブランチで、そのうち 1 つのシナリオの step を変更している
      When 開発者が、変更を PR に push する
      Then 変更したシナリオだけが、実行の対象になる

    @component @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-003-002
    Scenario: PR で Rule の文だけを変更していると、テスト環境のテストを実行しない
      Given 開発者が、PR のブランチで、Rule の文だけを変更している
      When 開発者が、変更を PR に push する
      Then 実行の対象になるシナリオが、1 つも無い

    @component @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-003-003
    Scenario: PR でテスト環境につなぐ target が実行しないシナリオだけを変更していると、テスト環境のテストを実行しない
      Given 開発者が、PR のブランチで、テスト環境につなぐ target が実行しないシナリオだけを変更している
      When 開発者が、変更を PR に push する
      Then 実行の対象になるシナリオが、1 つも無い

  @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-004
  Rule: テスト環境につなぐ target は、もし GitHub Actions の実行が失敗し、結論がシナリオの期待と異なるなら、失敗した step のログを job と step の名前とともに出力する

    @system @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-004-001
    Scenario: 成功するはずのワークフローの実行が失敗すると、失敗した step のログを、job と step の名前とともに出力する
      Given シナリオに、ボードを同期するワークフローの実行が成功することの確認がある
      And テスト環境で、ボードを同期するワークフローの実行が失敗する
      And 失敗した step のログに、Issue をボードに書き込めなかったことが記載されている
      When 開発者が、ワークフローの実行を確認するシナリオを実行する
      Then 失敗した job と step の名前が出力される
      And 失敗した step のログの、Issue をボードに書き込めなかったことが出力される

  @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-005
  Rule: テスト環境につなぐ target は、もし失敗した step のログを GitHub から取得できないなら、ログを取得できない理由を出力する

    @system @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-005-001
    Scenario: 失敗した step のログが GitHub に無いと、実行の結論と、ログを取得できない理由を出力する
      Given シナリオに、ボードを同期するワークフローの実行が成功することの確認がある
      And テスト環境で、ボードを同期するワークフローの実行が失敗する
      And GitHub に、失敗した step のログが無い
      When 開発者が、ワークフローの実行を確認するシナリオを実行する
      Then 実行の結論として、失敗が出力される
      And ログを取得できない理由として、GitHub にログの無いことが出力される

  @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-006
  Rule: `test-features` とテスト環境につなぐ target は、シナリオの実行が完了すると、結果を Cucumber Messages で出力する

    @component-integration @SCENARIO_RUNS-COMMAND-SCENARIO_RUN-006-001
    Scenario: 成功するシナリオと失敗するシナリオを実行すると、2 つのシナリオの識別子と状態を、Cucumber Messages で出力する
      Given project に、成功するシナリオと失敗するシナリオが 1 つずつある
      When 開発者が、project の `test-features` を実行する
      Then 出力された Cucumber Messages に、2 つのシナリオの識別子がある
      And 成功したシナリオの状態が PASSED に、失敗したシナリオの状態が FAILED になる
