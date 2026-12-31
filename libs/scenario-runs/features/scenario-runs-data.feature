Feature: データ

  @req-scenario-runs-data-001
  Rule: 採点まで終わった eval は、合否にかかわらず、実行の記録を 1 つ追加する。記録には、実行したコミット・結果・評価で読み込まれたファイルを記載する。読み込まれたファイルを特定できないときは、不明と記載する

    @system-integration @scenario-scenario-runs-data-001
    Scenario: w-ready のスキルを読み込んだ eval を実行すると、実行したコミットと、読み込まれた w-ready のスキルのファイルを記録する
      Given リポジトリの最新のコミットに、w-ready のスキルと eval のシナリオがある
      And w-ready のスキルを読み込んだ Claude が、すべての採点に合格する
      When 開発者が、w-ready の eval を実行する
      Then 実行の記録が 1 つ追加される
      And 記録に、最新のコミットが記載される
      And 記録に、読み込まれたファイルとして、最新のコミットにある w-ready のスキルのファイルが記載される

    @system-integration @scenario-scenario-runs-data-002
    Scenario: pecot-workflow の MCP ツールを呼び出した eval を実行すると、MCP サーバのビルドに使用するファイルを、読み込まれたファイルに含める
      Given 評価される Claude が、pecot-workflow の MCP ツールを呼び出す
      When 開発者が、MCP ツールを呼び出す eval を実行する
      Then 読み込まれたファイルに、MCP サーバのビルドに使用するファイルが含まれる
      And 読み込まれたファイルに、MCP サーバに同梱するライブラリのファイルも含まれる

    @component-integration @scenario-scenario-runs-data-003
    Scenario: 評価される Claude がプラグインのファイルをシェルのコマンドで読み込むと、読み込まれたファイルを不明と記録する
      Given リポジトリの最新のコミットに、w-ready のスキルと eval のシナリオがある
      And 評価される Claude が、プラグインのファイルをシェルのコマンドで読み込む
      When 開発者が、w-ready の eval を実行する
      Then 実行の記録が 1 つ追加される
      And 記録に、読み込まれたファイルが不明と記載される

    @component-integration @scenario-scenario-runs-data-004
    Scenario: 採点の 33% だけに合格した eval を実行すると、不合格として記録する
      Given リポジトリの最新のコミットに、w-ready のスキルと eval のシナリオがある
      And 評価される Claude が、採点の 33% だけに合格する
      When 開発者が、w-ready の eval を実行する
      Then 実行の記録が 1 つ追加される
      And 記録に、結果が不合格と記載される

  @req-scenario-runs-data-002
  Rule: 評価で読み込まれたファイルにコミットしていない変更があれば、記録しない。記録のコミットから、評価したときのファイルの内容を取得できるようにするため

    @system-integration @scenario-scenario-runs-data-005
    Scenario: w-ready のスキルのファイルをコミットせずに変更していると、記録せずに、変更したファイルを表示する
      Given リポジトリの最新のコミットに、w-ready のスキルと eval のシナリオがある
      And w-ready のスキルを読み込んだ Claude が、すべての採点に合格する
      And 開発者が、w-ready のスキルのファイルを、コミットせずに変更している
      When 開発者が、w-ready の eval を実行する
      Then 実行の記録が追加されない
      And 実行を記録できない理由として、変更した w-ready のスキルのファイルが表示される

  @req-scenario-runs-data-003
  Rule: 採点まで終わらなかった eval は、不合格として記録せず、シナリオを失敗にして理由を表示する

    @component-integration @scenario-scenario-runs-data-006
    Scenario: 評価が費用の上限によって途中で打ち切られると、記録せずに失敗する
      Given リポジトリの最新のコミットに、w-ready のスキルと eval のシナリオがある
      And w-ready の評価が、費用の上限によって途中で打ち切られる
      When 開発者が、w-ready の eval を実行する
      Then 実行の記録が追加されない
      And eval のシナリオが、評価が途中で打ち切られたことを理由に失敗する

    @component-integration @scenario-scenario-runs-data-007
    Scenario: 評価がエラーで終了して採点されないと、記録せずに失敗する
      Given リポジトリの最新のコミットに、w-ready のスキルと eval のシナリオがある
      And w-ready の評価が、採点の前にエラーで終了する
      When 開発者が、w-ready の eval を実行する
      Then 実行の記録が追加されない
      And eval のシナリオが、評価が採点されなかったことを理由に失敗する

  @req-scenario-runs-data-004
  Rule: 同じブランチで前に追加した記録は、次の記録を追加するときに削除する。main にある記録は削除しない

    @system-integration @scenario-scenario-runs-data-008
    Scenario: 同じブランチで w-ready の eval を 2 回実行すると、1 回目の記録だけを削除する
      Given main に、w-ready の eval の実行の記録が 1 つある
      And main から分岐したブランチに、w-ready の eval の 1 回目の記録がある
      When 開発者が、w-ready の eval を再実行する
      Then main の記録と、2 回目の記録だけが残る

  @req-scenario-runs-data-005
  Rule: 同じ Scenario の eval を実行した複数のブランチは、実行の記録をコンフリクトせずにマージできる

    @system-integration @scenario-scenario-runs-data-009
    Scenario: 2 つのブランチで w-pr の eval を実行していると、実行の記録がコンフリクトせずにマージできる
      Given main から分岐した 2 つのブランチで、w-pr のスキルをそれぞれ変更している
      And 2 つのブランチに、w-pr の eval の実行の記録をそれぞれコミットしている
      And 1 つ目のブランチが、main にマージされている
      When 開発者が、2 つ目のブランチに main をマージする
      Then 実行の記録がコンフリクトしない
