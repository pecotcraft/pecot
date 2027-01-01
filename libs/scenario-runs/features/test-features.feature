Feature: test-features

  @req-test-features-001
  Rule: テスト環境につなぐ target は、同じ project の `test-features` の対象外のシステムテストとシステム統合テストのシナリオを、eval を除いてすべて実行する

    @component @scenario-test-features-001
    Scenario: 記録が無い eval とシステムテストがあると、テスト環境につなぐ target は、システムテストだけを実行する
      Given pecot-workflow に、実行の記録が無い eval のシナリオがある
      And pecot-workflow に、システムテストのシナリオがある
      When 開発者が、pecot-workflow のテスト環境につなぐ target を実行する
      Then システムテストのシナリオだけが実行される
      And Claude による評価が開始されない

    @system @scenario-test-features-002
    Scenario: システムテストとコンポーネント統合テストのシナリオがあると、テスト環境につなぐ target は、システムテストだけを実行する
      Given システムテストのシナリオが 1 つある
      And 失敗するコンポーネント統合テストのシナリオが 1 つある
      When 開発者が、テスト環境につなぐ target を実行する
      Then 1 つのシナリオだけが実行される
      And 実行が成功する

    @system @scenario-test-features-003
    Scenario: システムテストとシステム統合テストのシナリオがあると、テスト環境につなぐ target は、両方を実行する
      Given システムテストのシナリオが 1 つある
      And システム統合テストのシナリオが 1 つある
      When 開発者が、テスト環境につなぐ target を実行する
      Then 2 つのシナリオが実行される
      And 実行が成功する

    @component-integration @scenario-test-features-004
    Scenario: ci に GitHub のテスト環境につなぐシナリオとつながないシナリオがあると、ci のテスト環境につなぐ target は、つなぐシナリオだけを実行する
      Given ci に、GitHub のテスト環境につなぐシステム統合テストのシナリオがある
      And ci に、GitHub のテスト環境につながないシステム統合テストのシナリオがある
      When 開発者が、ci のテスト環境につなぐ target を実行する
      Then GitHub のテスト環境につなぐシナリオだけが実行される

    @component-integration @scenario-test-features-005
    Scenario: ci に GitHub のテスト環境につなぐシナリオとつながないシナリオがあると、ci の `test-features` は、つながないシナリオだけを実行する
      Given ci に、GitHub のテスト環境につなぐシステム統合テストのシナリオがある
      And ci に、GitHub のテスト環境につながないシステム統合テストのシナリオがある
      When 開発者が、ci の `test-features` を実行する
      Then GitHub のテスト環境につながないシナリオだけが実行される

    @component-integration @scenario-test-features-006
    Scenario: テスト環境につなぐ target がある ci 以外の project にシステムテストのシナリオがあると、`test-features` は、そのシナリオを実行しない
      Given コンポーネント統合テストのシナリオが 1 つある
      And 失敗するシステムテストのシナリオが 1 つある
      When 開発者が、テスト環境につなぐ target がある ci 以外の各 project で、`test-features` を実行する
      Then どの project でも、1 つのシナリオだけが実行される
      And どの project でも、実行が成功する

    @component-integration @scenario-test-features-007
    Scenario: テスト環境につなぐ target がある ci 以外の project にシステム統合テストのシナリオがあると、`test-features` は、そのシナリオを実行しない
      Given コンポーネント統合テストのシナリオが 1 つある
      And 失敗するシステム統合テストのシナリオが 1 つある
      When 開発者が、テスト環境につなぐ target がある ci 以外の各 project で、`test-features` を実行する
      Then どの project でも、1 つのシナリオだけが実行される
      And どの project でも、実行が成功する

  @req-test-features-002
  Rule: テスト環境につなぐ target は、実行するシナリオの内容を変更していなければ、`.feature` を変更していても、前回の結果を使用する

    @component @scenario-test-features-008
    Scenario: Rule の文と eval のシナリオだけを変更して push すると、前回の結果を使用する
      Given PR の CI で、テスト環境につなぐ target が成功している
      When 開発者が、Rule の文と eval のシナリオだけを変更して、PR に push する
      Then 前回の結果が使用される

    @component @scenario-test-features-009
    Scenario: テスト環境につなぐ target が実行するシナリオの step を変更して push すると、シナリオを実行し直す
      Given PR の CI で、テスト環境につなぐ target が成功している
      When 開発者が、テスト環境につなぐ target が実行するシナリオの step を変更して、PR に push する
      Then 前回の結果が使用されない

    @component @scenario-test-features-010
    Scenario: シナリオの step を変更した後に、前回の結果を使用できるかを CI が確認すると、シナリオを実行せずに終了する
      Given PR の CI で、テスト環境につなぐ target が成功している
      And その後に、開発者が、テスト環境につなぐ target が実行するシナリオの step を変更している
      When CI が、テスト環境を確保する前に、前回の結果を使用できるかを確認する
      Then シナリオが実行されない
      And 前回の結果を使用できないことが、CI に返る

  @req-test-features-003
  Rule: テスト環境につなぐ target は、CI では、PR が変更した Scenario だけを実行する

    @component @scenario-test-features-011
    Scenario: PR で 2 つのシナリオのうち 1 つを変更していると、変更したシナリオだけを実行する
      Given `.feature` に、テスト環境につなぐ target が実行するシナリオが 2 つある
      And 開発者が、PR のブランチで、そのうち 1 つのシナリオの step を変更している
      When 開発者が、変更を PR に push する
      Then 変更したシナリオだけが、実行の対象になる

    @component @scenario-test-features-012
    Scenario: PR で Rule の文だけを変更していると、テスト環境のテストを実行しない
      Given 開発者が、PR のブランチで、Rule の文だけを変更している
      When 開発者が、変更を PR に push する
      Then 実行の対象になるシナリオが、1 つも無い

    @component @scenario-test-features-013
    Scenario: PR でテスト環境につなぐ target が実行しないシナリオだけを変更していると、テスト環境のテストを実行しない
      Given 開発者が、PR のブランチで、テスト環境につなぐ target が実行しないシナリオだけを変更している
      When 開発者が、変更を PR に push する
      Then 実行の対象になるシナリオが、1 つも無い

  @req-test-features-004
  Rule: test-features-eval は、main から変更されたスキルの eval だけを、ブランチごとに 1 度実行する。実行済みの eval は、開発者が再実行を指定したときだけ実行する。開発者がシナリオか全件を指定したときは、指定されたものを実行する

    @system @scenario-test-features-014
    Scenario: スキル以外のファイルだけを変更したブランチだと、eval を 1 つも実行しない
      Given main から分岐したブランチで、スキル以外のファイルだけを変更している
      When 開発者が、変更したスキルの eval を実行する
      Then eval が 1 つも実行されない
      And Claude による評価が開始されない

    @system @scenario-test-features-015
    Scenario: w-pr のスキルの手順書だけを変更したブランチだと、w-pr の eval だけを実行する
      Given main から分岐したブランチで、w-pr のスキルの手順書だけを変更している
      When 開発者が、変更したスキルの eval を実行する
      Then w-pr の eval だけが実行される

    @component @scenario-test-features-016
    Scenario: w-pr の eval をブランチで実行済みだと、w-pr の eval を実行しない
      Given w-pr のスキルを変更したブランチに、そのブランチで実行した w-pr の eval の記録がある
      When 開発者が、変更したスキルの eval を実行する
      Then eval が 1 つも実行されない

    @component @scenario-test-features-017
    Scenario: w-pr の eval を実行した後にブランチを main の先頭に rebase していても、w-pr の eval を実行しない
      Given w-pr のスキルを変更したブランチに、そのブランチで実行した w-pr の eval の記録がある
      And 記録の後に、ブランチを main の先頭に rebase している
      When 開発者が、変更したスキルの eval を実行する
      Then eval が 1 つも実行されない

    @component @scenario-test-features-018
    Scenario: w-pr のスキルを変更したブランチに main で実行した記録だけがあると、w-pr の eval を実行する
      Given w-pr のスキルを変更したブランチに、main で実行した w-pr の eval の記録だけがある
      When 開発者が、変更したスキルの eval を実行する
      Then w-pr の eval だけが実行される

    @component @scenario-test-features-019
    Scenario: 再実行を指定すると、ブランチで実行済みの w-pr の eval を実行する
      Given w-pr のスキルを変更したブランチに、そのブランチで実行した w-pr の eval の記録がある
      When 開発者が、再実行を指定して、変更したスキルの eval を実行する
      Then w-pr の eval だけが実行される

    @system-integration @scenario-test-features-020
    Scenario: 別の PR の w-pr の eval の記録を main から取り込んでも、ブランチで実行済みの w-pr の eval を実行しない
      Given w-pr のスキルを変更したブランチに、そのブランチで実行した w-pr の eval の記録がある
      And 別の PR で後から実行した w-pr の eval の記録が、main にマージされている
      And ブランチに、main を取り込んでいる
      When 開発者が、変更したスキルの eval を実行する
      Then eval が 1 つも実行されない

    @system-integration @scenario-test-features-021
    Scenario: ブランチの分岐の後に main で w-active のスキルを変更していると、ブランチで変更した w-pr の eval だけを実行する
      Given main から分岐したブランチで、w-pr のスキルを変更してコミットしている
      And 分岐の後に、main で w-active のスキルを変更してコミットしている
      When 開発者が、変更したスキルの eval を実行する
      Then w-pr の eval だけが実行される

    @system-integration @scenario-test-features-022
    Scenario: w-pr のスキルに未追跡のファイルがあると、w-pr の eval を実行する
      Given main から分岐したブランチの w-pr のスキルに、未追跡のファイルがある
      When 開発者が、変更したスキルの eval を実行する
      Then w-pr の eval だけが実行される

    @component @scenario-test-features-023
    Scenario: スキルを変更していないブランチで w-pr のシナリオを指定すると、w-pr の eval を実行する
      Given main から分岐したブランチで、どのスキルも変更していない
      When 開発者が、w-pr のシナリオを指定して、eval を実行する
      Then w-pr の eval だけが実行される

  @req-test-features-005
  Rule: eval は、インストール済みの版ではなく、作業ツリーのプラグインを評価する。モデルを固定して 3 回実行し、3 回とも、すべての採点に合格したときだけ合格にする。1 回のコマンドの費用には上限がある

    @component @scenario-test-features-024
    Scenario: w-pr の eval を実行すると、固定のモデルと費用の上限で、3 回評価する
      Given w-pr の eval のシナリオがある
      When 開発者が、w-pr の eval を実行する
      Then 評価と採点に、固定のモデルが使用される
      And プラグインを読み込んだ評価が、3 回実行される
      And 3 回ともすべての採点に合格することが、合格の条件になる
      And 評価の費用に、上限が設定される

    @component @scenario-test-features-025
    Scenario: 3 回の評価のうち 1 回が不合格だと、eval を不合格にする
      Given 評価される Claude が、3 回の評価のうち 2 回だけで、すべての採点に合格する
      When 開発者が、w-pr の eval を実行する
      Then eval の結果が不合格になる
      And 記録に、プラグインを読み込まない評価の通過率が記載されない

    @component-integration @scenario-test-features-026
    Scenario: w-pr のスキルをコミットせずに変更していると、変更した w-pr のスキルを評価する
      Given 開発者が、w-pr のスキルを、コミットせずに変更している
      When 開発者が、w-pr の eval を実行する
      Then 評価されるプラグインに、変更した w-pr のスキルが含まれる

  @req-test-features-006
  Rule: eval のシナリオは、Given で評価の前の状態を、When で利用者の依頼を、Then で採点の基準を指定する。Then は、決まった形の文なら機械で、採点の定義を付けていればその定義で、ほかはモデルで採点する。形に誤りのあるシナリオは、評価の前に失敗とする

    @component @scenario-test-features-027
    Scenario: Then に「子のセッションが w-pr スキルを呼び出す」と記載していると、スキルを呼び出したかを機械が採点する
      Given eval のシナリオの Then に「子のセッションが w-pr スキルを呼び出す」と記載している
      When 開発者が、eval のシナリオを実行する
      Then 採点の基準が、w-pr のスキルを呼び出したかの、機械による判定になる

    @component @scenario-test-features-028
    Scenario: Then に採点の定義を指定していると、その定義で採点する
      Given eval のシナリオの Then に、「Closes #7」の有無を判定する採点の定義を指定している
      When 開発者が、eval のシナリオを実行する
      Then 採点の基準が、Then に指定した採点の定義になる

    @component @scenario-test-features-029
    Scenario: Then に「返信に、PR の URL と、CI を待つことが書かれている」とだけ記載していると、モデルが採点する
      Given eval のシナリオの Then に「返信に、PR の URL と、CI を待つことが書かれている」と記載している
      When 開発者が、eval のシナリオを実行する
      Then 採点の基準が、Then の文を基準にした、モデルによる判定になる

    @component-integration @scenario-test-features-030
    Scenario: eval のシナリオの When に依頼の文が無いと、評価を開始せずに失敗する
      Given When に依頼の文が無い eval のシナリオがある
      When 開発者が、eval のシナリオを実行する
      Then 実行が、依頼の文が無いことを理由に失敗する
      And Claude による評価が開始されない

  @req-test-features-007
  Rule: eval は、評価するスキルの gh と pecot-workflow の MCP サーバが GitHub へ送る要求に、シナリオで用意した応答を返す。用意していない要求は失敗にする

    @component @scenario-test-features-031
    Scenario: PR の応答を用意していると、gh の要求に、PR の状態と先頭のコミットを返す
      Given eval のシナリオに、PR の応答を用意している
      When 評価されるスキルが、gh で PR を取得する
      Then 応答に、PR の状態・マージの有無・マージの可否・先頭のコミットが含まれる

    @component @scenario-test-features-032
    Scenario: PR のチェックの応答を用意していると、gh の要求に、ページごとの応答の一覧を返す
      Given eval のシナリオに、PR のチェックが成功した応答を用意している
      When 評価されるスキルが、gh で PR のチェックをすべてのページから取得する
      Then 応答が、ページごとの応答の一覧になる

    @component @scenario-test-features-033
    Scenario: 同じ PR の応答を 2 つ用意していると、gh の要求に、用意した順番で応答を返す
      Given eval のシナリオに、同じ PR の応答を 2 つ用意している
      And 1 つ目の応答では、PR が開いている
      And 2 つ目の応答では、PR がマージされている
      When 評価されるスキルが、gh で PR を 3 回取得する
      Then 1 回目の応答では、PR が開いている
      And 2 回目と 3 回目の応答では、PR がマージされている

    @component @scenario-test-features-034
    Scenario: PR #21 の応答だけを用意していると、PR #22 を取得する gh の要求を失敗にする
      Given eval のシナリオに、PR #21 の応答だけを用意している
      When 評価されるスキルが、gh で PR #22 を取得する
      Then gh の要求が、GitHub に送信されない
      And gh が、エラーメッセージを表示して失敗する

    @component @scenario-test-features-035
    Scenario: PR の応答を用意した eval を実行すると、評価されるスキルの gh が、用意した応答を返す
      Given eval のシナリオに、PR の応答を用意している
      When 開発者が、w-pr の eval を実行する
      Then 評価されるスキルの gh が、用意した PR の応答を返す

    @component-integration @scenario-test-features-036
    Scenario: PR のチェックが成功した応答を用意していると、pecot-workflow の MCP サーバが、CI の成功を返す
      Given eval のシナリオに、PR の応答を用意している
      And eval のシナリオに、PR の履歴が 1 件も無い応答を用意している
      And eval のシナリオに、PR のチェックが成功した応答を用意している
      When 評価されるスキルが、pecot-workflow の MCP ツールで、PR の CI の完了を待つ
      Then CI が成功したことが返る

  @req-test-features-008
  Rule: eval は、評価するスキルが書き込める一時ディレクトリを作成し、実行の後に削除する

    @component @scenario-test-features-037
    Scenario: キャッシュのディレクトリを指定していないと、一時ディレクトリを既定のキャッシュのディレクトリに作成し、実行の後に削除する
      Given 開発者が、キャッシュのディレクトリを指定していない
      When 開発者が、w-pr の eval を実行する
      Then 評価されるスキルの一時ディレクトリが、既定のキャッシュのディレクトリの下に作成される
      And 実行の後に、その一時ディレクトリが削除されている

    @component @scenario-test-features-038
    Scenario: キャッシュのディレクトリを絶対パスで指定していると、一時ディレクトリを指定したディレクトリに作成する
      Given 開発者が、キャッシュのディレクトリを絶対パスで指定している
      When 開発者が、w-pr の eval を実行する
      Then 評価されるスキルの一時ディレクトリが、指定したキャッシュのディレクトリの下に作成される

    @component @scenario-test-features-039
    Scenario: キャッシュのディレクトリに eval の一時ディレクトリの保存先が無いと、保存先を作成して評価する
      Given キャッシュのディレクトリに、eval の一時ディレクトリの保存先が無い
      When 開発者が、w-pr の eval を実行する
      Then eval の一時ディレクトリの保存先が作成される
      And Claude による評価が開始される

    @component @scenario-test-features-040
    Scenario: 25 時間前と 1 時間前に更新した一時ディレクトリが残っていると、25 時間前に更新した一時ディレクトリだけを削除する
      Given 25 時間前に更新した eval の一時ディレクトリが残っている
      And 1 時間前に更新した eval の一時ディレクトリが残っている
      When 開発者が、w-pr の eval を実行する
      Then 25 時間前に更新した一時ディレクトリが削除される
      And 1 時間前に更新した一時ディレクトリが削除されない

  @req-test-features-009
  Rule: テスト環境につなぐ target は、もし GitHub Actions の実行が失敗し、結論がシナリオの期待と異なるなら、失敗した step のログを job と step の名前とともに出力する

    @system @scenario-test-features-041
    Scenario: 成功するはずのワークフローの実行が失敗すると、失敗した step のログを、job と step の名前とともに出力する
      Given シナリオに、ボードを同期するワークフローの実行が成功することの確認がある
      And テスト環境で、ボードを同期するワークフローの実行が失敗する
      And 失敗した step のログに、Issue をボードに書き込めなかったことが記載されている
      When 開発者が、ワークフローの実行を確認するシナリオを実行する
      Then 失敗した job と step の名前が出力される
      And 失敗した step のログの、Issue をボードに書き込めなかったことが出力される

  @req-test-features-010
  Rule: テスト環境につなぐ target は、もし失敗した step のログを GitHub から取得できないなら、ログを取得できない理由を出力する

    @system @scenario-test-features-042
    Scenario: 失敗した step のログが GitHub に無いと、実行の結論と、ログを取得できない理由を出力する
      Given シナリオに、ボードを同期するワークフローの実行が成功することの確認がある
      And テスト環境で、ボードを同期するワークフローの実行が失敗する
      And GitHub に、失敗した step のログが無い
      When 開発者が、ワークフローの実行を確認するシナリオを実行する
      Then 実行の結論として、失敗が出力される
      And ログを取得できない理由として、GitHub にログの無いことが出力される

  @req-test-features-011
  Rule: `test-features` とテスト環境につなぐ target は、シナリオの実行が完了すると、結果を Cucumber Messages で出力する

    @component-integration @scenario-test-features-043
    Scenario: 成功するシナリオと失敗するシナリオを実行すると、2 つのシナリオの識別子と状態を、Cucumber Messages で出力する
      Given project に、成功するシナリオと失敗するシナリオが 1 つずつある
      When 開発者が、project の `test-features` を実行する
      Then 出力された Cucumber Messages に、2 つのシナリオの識別子がある
      And 成功したシナリオの状態が PASSED に、失敗したシナリオの状態が FAILED になる

  @req-test-features-012
  Rule: 採点まで終わった eval は、合否にかかわらず、実行の記録を 1 つ追加する。記録には、実行したコミット・結果・評価で読み込まれたファイルを記載する。読み込まれたファイルを特定できないときは、不明と記載する

    @system-integration @scenario-test-features-044
    Scenario: w-ready のスキルを読み込んだ eval を実行すると、実行したコミットと、読み込まれた w-ready のスキルのファイルを記録する
      Given リポジトリの最新のコミットに、w-ready のスキルと eval のシナリオがある
      And w-ready のスキルを読み込んだ Claude が、すべての採点に合格する
      When 開発者が、w-ready の eval を実行する
      Then 実行の記録が 1 つ追加される
      And 記録に、最新のコミットが記載される
      And 記録に、読み込まれたファイルとして、最新のコミットにある w-ready のスキルのファイルが記載される

    @system-integration @scenario-test-features-045
    Scenario: pecot-workflow の MCP ツールを呼び出した eval を実行すると、MCP サーバのビルドに使用するファイルを、読み込まれたファイルに含める
      Given 評価される Claude が、pecot-workflow の MCP ツールを呼び出す
      When 開発者が、MCP ツールを呼び出す eval を実行する
      Then 読み込まれたファイルに、MCP サーバのビルドに使用するファイルが含まれる
      And 読み込まれたファイルに、MCP サーバに同梱するライブラリのファイルも含まれる

    @component-integration @scenario-test-features-046
    Scenario: 評価される Claude がプラグインのファイルをシェルのコマンドで読み込むと、読み込まれたファイルを不明と記録する
      Given リポジトリの最新のコミットに、w-ready のスキルと eval のシナリオがある
      And 評価される Claude が、プラグインのファイルをシェルのコマンドで読み込む
      When 開発者が、w-ready の eval を実行する
      Then 実行の記録が 1 つ追加される
      And 記録に、読み込まれたファイルが不明と記載される

    @component-integration @scenario-test-features-047
    Scenario: 採点の 33% だけに合格した eval を実行すると、不合格として記録する
      Given リポジトリの最新のコミットに、w-ready のスキルと eval のシナリオがある
      And 評価される Claude が、採点の 33% だけに合格する
      When 開発者が、w-ready の eval を実行する
      Then 実行の記録が 1 つ追加される
      And 記録に、結果が不合格と記載される

  @req-test-features-013
  Rule: 評価で読み込まれたファイルにコミットしていない変更があれば、記録しない。記録のコミットから、評価したときのファイルの内容を取得できるようにするため

    @system-integration @scenario-test-features-048
    Scenario: w-ready のスキルのファイルをコミットせずに変更していると、記録せずに、変更したファイルを表示する
      Given リポジトリの最新のコミットに、w-ready のスキルと eval のシナリオがある
      And w-ready のスキルを読み込んだ Claude が、すべての採点に合格する
      And 開発者が、w-ready のスキルのファイルを、コミットせずに変更している
      When 開発者が、w-ready の eval を実行する
      Then 実行の記録が追加されない
      And 実行を記録できない理由として、変更した w-ready のスキルのファイルが表示される

  @req-test-features-014
  Rule: 採点まで終わらなかった eval は、不合格として記録せず、シナリオを失敗にして理由を表示する

    @component-integration @scenario-test-features-049
    Scenario: 評価が費用の上限によって途中で打ち切られると、記録せずに失敗する
      Given リポジトリの最新のコミットに、w-ready のスキルと eval のシナリオがある
      And w-ready の評価が、費用の上限によって途中で打ち切られる
      When 開発者が、w-ready の eval を実行する
      Then 実行の記録が追加されない
      And eval のシナリオが、評価が途中で打ち切られたことを理由に失敗する

    @component-integration @scenario-test-features-050
    Scenario: 評価がエラーで終了して採点されないと、記録せずに失敗する
      Given リポジトリの最新のコミットに、w-ready のスキルと eval のシナリオがある
      And w-ready の評価が、採点の前にエラーで終了する
      When 開発者が、w-ready の eval を実行する
      Then 実行の記録が追加されない
      And eval のシナリオが、評価が採点されなかったことを理由に失敗する

  @req-test-features-015
  Rule: 同じブランチで前に追加した記録は、次の記録を追加するときに削除する。main にある記録は削除しない

    @system-integration @scenario-test-features-051
    Scenario: 同じブランチで w-ready の eval を 2 回実行すると、1 回目の記録だけを削除する
      Given main に、w-ready の eval の実行の記録が 1 つある
      And main から分岐したブランチに、w-ready の eval の 1 回目の記録がある
      When 開発者が、w-ready の eval を再実行する
      Then main の記録と、2 回目の記録だけが残る

  @req-test-features-016
  Rule: 同じ Scenario の eval を実行した複数のブランチは、実行の記録をコンフリクトせずにマージできる

    @system-integration @scenario-test-features-052
    Scenario: 2 つのブランチで w-pr の eval を実行していると、実行の記録がコンフリクトせずにマージできる
      Given main から分岐した 2 つのブランチで、w-pr のスキルをそれぞれ変更している
      And 2 つのブランチに、w-pr の eval の実行の記録をそれぞれコミットしている
      And 1 つ目のブランチが、main にマージされている
      When 開発者が、2 つ目のブランチに main をマージする
      Then 実行の記録がコンフリクトしない
