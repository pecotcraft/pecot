Feature: scenario-runs

  @req-scenario-runs-001
  Rule: scenario-runs select は、現在のファイルと一致する記録が 1 つも無い eval を、`no-record`・`changed`・`unknown-files` のどれかの理由とともに出力する

    @system @scenario-scenario-runs-001
    Scenario: 実行の記録が無い w-pr の eval があると、理由 `no-record` とともに出力する
      Given リポジトリに、実行の記録が無い w-pr の eval がある
      When 開発者が、再実行が必要な eval の一覧を取得する
      Then w-pr の eval が、理由 `no-record` とともに出力される

    @system-integration @scenario-scenario-runs-002
    Scenario: 記録の後に w-pr のスキルを変更していると、w-pr の eval を理由 `changed` とともに出力する
      Given リポジトリに、w-pr のスキルを読み込んだ w-pr の eval の記録がある
      And 記録の後に、開発者が w-pr のスキルを変更している
      When 開発者が、再実行が必要な eval の一覧を取得する
      Then w-pr の eval が、理由 `changed` とともに出力される

    @system @scenario-scenario-runs-003
    Scenario: 記録の後に w-pr のスキルの手順書を削除していると、w-pr の eval を理由 `changed` とともに出力する
      Given リポジトリに、w-pr のスキルとその手順書を読み込んだ w-pr の eval の記録がある
      And 記録の後に、開発者が w-pr のスキルの手順書を削除している
      When 開発者が、再実行が必要な eval の一覧を取得する
      Then w-pr の eval が、理由 `changed` とともに出力される

    @system @scenario-scenario-runs-004
    Scenario: 読み込まれたファイルが不明の記録だけがあると、w-pr の eval を理由 `unknown-files` とともに出力する
      Given リポジトリに、読み込まれたファイルが不明と記載された w-pr の eval の記録だけがある
      When 開発者が、再実行が必要な eval の一覧を取得する
      Then w-pr の eval が、理由 `unknown-files` とともに出力される

    @system-integration @scenario-scenario-runs-005
    Scenario: 現在のファイルと一致する 10 時の記録があると、一致しない 11 時の記録があっても、w-pr の eval を出力しない
      Given リポジトリに、現在のファイルと一致する、w-pr の eval の 10 時の記録がある
      And リポジトリに、現在のファイルと一致しない、w-pr の eval の 11 時の記録がある
      When 開発者が、再実行が必要な eval の一覧を取得する
      Then w-pr の eval が出力されない

    @system @scenario-scenario-runs-006
    Scenario: 実行の記録が無い eval とシステムテストがあると、eval だけを出力する
      Given リポジトリに、実行の記録が無い w-pr の eval がある
      And リポジトリに、実行の記録が無いシステムテストのシナリオがある
      When 開発者が、再実行が必要な eval の一覧を取得する
      Then w-pr の eval だけが出力される

  @req-scenario-runs-002
  Rule: scenario-runs prune は、`.feature` にあるシナリオの記録を、シナリオごとに 1 つ（コミットされたファイルと一致する記録を優先）を除いて削除する

    @system @scenario-scenario-runs-007
    Scenario: コミットされたファイルと一致する 10 時の記録と、一致しない 11 時の記録があると、11 時の記録だけを削除する
      Given リポジトリに、コミットされたファイルと一致する、w-pr の eval の 10 時の記録がある
      And リポジトリに、コミットされたファイルと一致しない、w-pr の eval の 11 時の記録がある
      When 開発者が、不要な実行の記録を削除する
      Then 11 時の記録が削除される
      And 10 時の記録が削除されない

  @req-scenario-runs-005
  Rule: scenario-runs prune は、`.feature` に無いシナリオの記録を、すべて削除する

    @system-integration @scenario-scenario-runs-008
    Scenario: `.feature` から削除したシナリオの記録が 2 つあると、2 つとも削除する
      Given リポジトリに、`.feature` にある w-pr の eval の記録が 1 つある
      And リポジトリに、`.feature` から削除したシナリオの記録が 2 つある
      When 開発者が、不要な実行の記録を削除する
      Then `.feature` から削除したシナリオの記録が、2 つとも削除される
      And w-pr の eval の記録が削除されない

  @req-scenario-runs-003
  Rule: scenario-runs allure は、@eval の Scenario の実行の記録だけを Allure の結果にする。@system と @system-integration の Scenario の結果は書かない

    @component-integration @scenario-scenario-runs-009
    Scenario: 記録のある eval と、記録の無いシステムテストがあると、eval の結果だけを作成する
      Given pecot-workflow に、記録がある eval のシナリオがある
      And pecot-workflow に、記録が無いシステムテストのシナリオがある
      When 開発者が、eval の記録を Allure の結果に変換する
      Then Allure の結果が、eval のシナリオにだけ作成される

    @component-integration @scenario-scenario-runs-010
    Scenario: 通過率が 1 から 0.67 に変わった eval の記録があると、結果に、今回と前回の通過率を記載する
      Given 通過率が 1 の eval の記録を、Allure の結果に変換している
      And その後に、通過率が 0.67 の eval の記録が追加されている
      When 開発者が、eval の記録を Allure の結果に変換する
      Then Allure の結果に、通過率・前回の通過率・実行の回数・合格の閾値が記載される
      And Allure が、変換した結果を、前回の結果と同じテストの履歴として扱う

    @component-integration @scenario-scenario-runs-011
    Scenario: 記録の無い eval があると、「実行の記録がありません」という理由のスキップにする
      Given pecot-workflow に、記録が無い eval のシナリオがある
      When 開発者が、eval の記録を Allure の結果に変換する
      Then eval の結果がスキップになる
      And スキップの理由が「実行の記録がありません」になる

    @system-integration @scenario-scenario-runs-012
    Scenario: リリースしたコミットに eval の記録があると、リリース版のテストレポートに、自動テストと並べて表示する
      Given pecot-workflow をリリースしたコミットに、eval の記録がある
      When GitHub Actions が、リリース版のテストレポートを作成する
      Then テストレポートの pecot-workflow の項目に、自動テストと eval のシナリオが並んで表示される

  @req-scenario-runs-004
  Rule: scenario-runs allure は、1 つの Scenario に記録が複数あるとき、最後に実行した記録を Allure の結果にする

    @component-integration @scenario-scenario-runs-013
    Scenario: 11 時に実行した記録が、10 時の記録より先に main へマージされていると、11 時の記録を結果にする
      Given 11 時に実行した、通過率が 0.67 の w-pr の eval の記録が、main にマージされている
      And その後に、10 時に実行した、通過率が 1 の w-pr の eval の記録が、main にマージされている
      When 開発者が、main の eval の記録を Allure の結果に変換する
      Then w-pr の eval の結果が失敗になる
      And w-pr の eval の通過率が 0.67 になる

  @req-scenario-runs-006
  Rule: scenario-runs は、eval のシナリオの名前を変更されると、変更前の記録を、同じシナリオの記録として使用する

    @component-integration @scenario-scenario-runs-014
    Scenario: 合格の記録がある w-pr の eval の名前を変更すると、変更前の記録の結果を合格として表示する
      Given w-pr の eval に、合格の記録がある
      And w-pr の eval のシナリオの名前が、記録の後に変更されている
      When 開発者が、eval の記録をテストレポートの結果に変換する
      Then w-pr の eval の結果が合格になる
